import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as shoppingListService from '../shoppingListService.js';
import { prisma } from '../../config/db.js';

// --- MOCK DEFINITIONS --- //
vi.mock('../../config/db.js', () => ({
  prisma: {
    shoppingListItem: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn()
    }
  }
}));

// --- HELPERS --- //
const ITEM_INCLUDE = {
  ingredient: { select: { id: true, name: true } },
  unit: { select: { id: true, abbreviation: true, name: true } },
  addedBy: { select: { alias: true, firstName: true } }
};

const mockItem = (overrides: any = {}) => ({
  id: 'item-1',
  householdId: 'house-1',
  ingredientId: 'ing-1',
  quantity: '1',
  unitId: null,
  bought: false,
  addedById: 'user-1',
  ingredient: { id: 'ing-1', name: 'Flour' },
  unit: null,
  addedBy: { alias: 'Bob', firstName: 'Bob' },
  ...overrides
});

describe('Shopping List Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getShoppingList', () => {
    it('queries by household ordered by createdAt asc with includes', async () => {
      vi.mocked(prisma.shoppingListItem.findMany).mockResolvedValue([] as any);

      await shoppingListService.getShoppingList('house-1');

      expect(prisma.shoppingListItem.findMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1' },
        include: ITEM_INCLUDE,
        orderBy: { createdAt: 'asc' }
      });
    });

    it('maps unit to abbreviation with name fallback and addedByName', async () => {
      vi.mocked(prisma.shoppingListItem.findMany).mockResolvedValue([
        mockItem({
          unit: { id: 'unit-1', abbreviation: null, name: 'Kilogram' },
          addedBy: { alias: null, firstName: 'Bob' }
        }),
        mockItem({
          id: 'item-2',
          ingredientId: 'ing-2',
          unit: { id: 'unit-2', abbreviation: 'tsp', name: 'Teaspoon' },
          addedBy: { alias: 'Bobby', firstName: 'Bob' }
        })
      ] as any);

      const result = await shoppingListService.getShoppingList('house-1');

      expect(result).toEqual([
        expect.objectContaining({ id: 'item-1', name: 'Flour', unit: 'Kilogram', addedByName: 'Bob' }),
        expect.objectContaining({ id: 'item-2', unit: 'tsp', addedByName: 'Bobby' })
      ]);
    });

    it('maps missing unit and addedBy to empty strings and null', async () => {
      vi.mocked(prisma.shoppingListItem.findMany).mockResolvedValue([
        mockItem({ unit: null, addedBy: null })
      ] as any);

      const result = await shoppingListService.getShoppingList('house-1');

      expect(result).toEqual([
        expect.objectContaining({ id: 'item-1', unit: '', addedByName: null, unitId: null, addedById: 'user-1' })
      ]);
    });
  });

  describe('addShoppingItems', () => {
    it('returns empty addedIds and makes no DB calls for an empty array', async () => {
      const result = await shoppingListService.addShoppingItems('house-1', 'user-1', []);

      expect(result).toEqual({ addedIds: [] });
      expect(prisma.shoppingListItem.findMany).not.toHaveBeenCalled();
      expect(prisma.shoppingListItem.createMany).not.toHaveBeenCalled();
    });

    it('filters invalid entries, dedupes duplicates, skips existing IDs, and creates only new ones', async () => {
      vi.mocked(prisma.shoppingListItem.findMany).mockResolvedValue([
        { ingredientId: 'ing-existing' }
      ] as any);
      vi.mocked(prisma.shoppingListItem.createMany).mockResolvedValue({ count: 1 } as any);

      const result = await shoppingListService.addShoppingItems('house-1', 'user-1', [
        { ingredientId: '', quantity: '1' },               // invalid: blank id
        { ingredientId: 123 as any, quantity: '1' },       // invalid: non-string id
        { ingredientId: 'ing-existing', quantity: '5' },   // already on the list: skipped
        { ingredientId: 'ing-dup', quantity: '1' },        // duplicate: superseded
        { ingredientId: 'ing-dup', quantity: '2', unitId: '', bought: true } // last wins
      ]);

      expect(result).toEqual({ addedIds: ['ing-dup'] });
      expect(prisma.shoppingListItem.findMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1', ingredientId: { in: ['ing-existing', 'ing-dup'] } },
        select: { ingredientId: true }
      });
      expect(prisma.shoppingListItem.createMany).toHaveBeenCalledWith({
        data: [
          {
            householdId: 'house-1',
            ingredientId: 'ing-dup',
            quantity: '2',
            unitId: null, // '' normalized to null so the FK never fails
            bought: true, // legacy import preserves checked state
            addedById: 'user-1'
          }
        ],
        skipDuplicates: true
      });
    });

    it('defaults missing or blank quantity to "1"', async () => {
      vi.mocked(prisma.shoppingListItem.findMany).mockResolvedValue([] as any);
      vi.mocked(prisma.shoppingListItem.createMany).mockResolvedValue({ count: 1 } as any);

      await shoppingListService.addShoppingItems('house-1', 'user-1', [
        { ingredientId: 'ing-1' }
      ]);

      expect(prisma.shoppingListItem.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            householdId: 'house-1',
            ingredientId: 'ing-1',
            quantity: '1',
            unitId: null,
            bought: false,
            addedById: 'user-1'
          })
        ],
        skipDuplicates: true
      });
    });

    it('does not call createMany when every item already exists', async () => {
      vi.mocked(prisma.shoppingListItem.findMany).mockResolvedValue([
        { ingredientId: 'ing-1' },
        { ingredientId: 'ing-2' }
      ] as any);

      const result = await shoppingListService.addShoppingItems('house-1', 'user-1', [
        { ingredientId: 'ing-1', quantity: '2' },
        { ingredientId: 'ing-2', quantity: '3' }
      ]);

      expect(result).toEqual({ addedIds: [] });
      expect(prisma.shoppingListItem.createMany).not.toHaveBeenCalled();
    });
  });

  describe('updateShoppingItem', () => {
    it('throws Shopping list item not found when the item is missing', async () => {
      vi.mocked(prisma.shoppingListItem.findUnique).mockResolvedValue(null);

      await expect(shoppingListService.updateShoppingItem('house-1', 'ing-missing', { bought: true }))
        .rejects.toThrow('Shopping list item not found');
      expect(prisma.shoppingListItem.update).not.toHaveBeenCalled();
    });

    it('updates only the provided fields and maps the returned item', async () => {
      vi.mocked(prisma.shoppingListItem.findUnique).mockResolvedValue(mockItem() as any);
      vi.mocked(prisma.shoppingListItem.update).mockResolvedValue(mockItem({ bought: true }) as any);

      const result = await shoppingListService.updateShoppingItem('house-1', 'ing-1', { bought: true });

      expect(prisma.shoppingListItem.update).toHaveBeenCalledWith({
        where: { householdId_ingredientId: { householdId: 'house-1', ingredientId: 'ing-1' } },
        data: { bought: true },
        include: ITEM_INCLUDE
      });
      expect(result).toEqual(
        expect.objectContaining({ id: 'item-1', ingredientId: 'ing-1', bought: true, addedByName: 'Bob' })
      );
    });

    it('normalizes blank quantity to "1" and empty unitId to null', async () => {
      vi.mocked(prisma.shoppingListItem.findUnique).mockResolvedValue(mockItem() as any);
      vi.mocked(prisma.shoppingListItem.update).mockResolvedValue(
        mockItem({ quantity: '1', unitId: null }) as any
      );

      await shoppingListService.updateShoppingItem('house-1', 'ing-1', { quantity: '   ', unitId: '' });

      expect(prisma.shoppingListItem.update).toHaveBeenCalledWith({
        where: { householdId_ingredientId: { householdId: 'house-1', ingredientId: 'ing-1' } },
        data: { quantity: '1', unitId: null },
        include: ITEM_INCLUDE
      });
    });
  });

  describe('removeShoppingItem / clearShoppingList', () => {
    it('removeShoppingItem deletes the matching item within the household', async () => {
      vi.mocked(prisma.shoppingListItem.deleteMany).mockResolvedValue({ count: 1 } as any);

      const result = await shoppingListService.removeShoppingItem('house-1', 'ing-1');

      expect(result).toBe(true);
      expect(prisma.shoppingListItem.deleteMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1', ingredientId: 'ing-1' }
      });
    });

    it('clearShoppingList deletes every item in the household', async () => {
      vi.mocked(prisma.shoppingListItem.deleteMany).mockResolvedValue({ count: 3 } as any);

      const result = await shoppingListService.clearShoppingList('house-1');

      expect(result).toBe(true);
      expect(prisma.shoppingListItem.deleteMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1' }
      });
    });
  });
});
