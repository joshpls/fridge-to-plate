import { describe, it, expect, vi, beforeEach } from 'vitest';
import { logActivity, getHouseholdActivity } from '../activityService.js';
import { prisma } from '../../config/db.js';

// --- MOCK DEFINITIONS --- //

vi.mock('../../config/db.js', () => ({
  prisma: {
    householdActivity: {
      create: vi.fn(),
      findMany: vi.fn()
    }
  }
}));

describe('Activity Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('logActivity', () => {
    it('writes through the provided transaction client when it exposes householdActivity', async () => {
      const tx = { householdActivity: { create: vi.fn().mockResolvedValue({}) } };

      await logActivity(tx, 'house-1', 'user-1', 'MEMBER_JOINED');

      expect(tx.householdActivity.create).toHaveBeenCalledWith({
        data: { householdId: 'house-1', actorId: 'user-1', type: 'MEMBER_JOINED' }
      });
      expect(prisma.householdActivity.create).not.toHaveBeenCalled();
    });

    it('falls back to the global prisma client when the client has no householdActivity', async () => {
      await logActivity({}, 'house-1', null, 'STAPLE_ADDED', { ingredientId: 'ing-1' });

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: { householdId: 'house-1', actorId: null, type: 'STAPLE_ADDED', metadata: { ingredientId: 'ing-1' } }
      });
    });

    it('returns silently when the resolved delegate has no create method', async () => {
      await expect(logActivity({ householdActivity: {} }, 'house-1', 'user-1', 'X')).resolves.toBeUndefined();
      expect(prisma.householdActivity.create).not.toHaveBeenCalled();
    });

    it('swallows write errors without throwing', async () => {
      vi.mocked(prisma.householdActivity.create).mockRejectedValueOnce(new Error('db down'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      await expect(logActivity({}, 'house-1', 'user-1', 'X')).resolves.toBeUndefined();

      expect(consoleSpy).toHaveBeenCalledWith('Failed to log household activity', expect.any(Error));
      consoleSpy.mockRestore();
    });
  });

  describe('getHouseholdActivity', () => {
    it('queries by household, includes the actor select, orders desc, and maps rows', async () => {
      const createdAt1 = new Date('2026-01-02T00:00:00.000Z');
      const createdAt2 = new Date('2026-01-01T00:00:00.000Z');
      vi.mocked(prisma.householdActivity.findMany).mockResolvedValue([
        {
          id: 'a1',
          type: 'MEMBER_JOINED',
          metadata: null,
          actor: { id: 'user-1', firstName: 'A', lastName: null, alias: 'ali', email: 'a@x.com' },
          createdAt: createdAt1
        },
        {
          id: 'a2',
          type: 'RECIPE_SHARED',
          metadata: { recipeId: 'r1' },
          actor: null,
          createdAt: createdAt2
        }
      ] as any);

      const result = await getHouseholdActivity('house-1', 10);

      expect(prisma.householdActivity.findMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1' },
        include: { actor: { select: { id: true, firstName: true, lastName: true, alias: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 10
      });
      expect(result).toEqual([
        { id: 'a1', type: 'MEMBER_JOINED', metadata: null, actor: { id: 'user-1', firstName: 'A', lastName: null, alias: 'ali', email: 'a@x.com' }, createdAt: createdAt1 },
        { id: 'a2', type: 'RECIPE_SHARED', metadata: { recipeId: 'r1' }, actor: null, createdAt: createdAt2 }
      ]);
    });

    it('clamps the limit into [1, 100] and defaults invalid values to 30', async () => {
      vi.mocked(prisma.householdActivity.findMany).mockResolvedValue([] as any);

      await getHouseholdActivity('house-1');
      expect(prisma.householdActivity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 30 }));

      await getHouseholdActivity('house-1', 500);
      expect(prisma.householdActivity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));

      await getHouseholdActivity('house-1', 0);
      expect(prisma.householdActivity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 30 }));

      await getHouseholdActivity('house-1', -5);
      expect(prisma.householdActivity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 1 }));

      await getHouseholdActivity('house-1', 'abc' as any);
      expect(prisma.householdActivity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 30 }));
    });
  });
});