import { prisma } from '../config/db.js';

const itemInclude = {
  ingredient: { select: { id: true, name: true } },
  unit: { select: { id: true, abbreviation: true, name: true } },
  addedBy: { select: { alias: true, firstName: true } }
};

const mapItem = (item: any) => ({
  id: item.id,
  ingredientId: item.ingredientId,
  name: item.ingredient?.name || '',
  quantity: item.quantity,
  unitId: item.unitId || null,
  unit: item.unit ? (item.unit.abbreviation || item.unit.name) : '',
  bought: !!item.bought,
  addedById: item.addedById || null,
  addedByName: item.addedBy ? (item.addedBy.alias || item.addedBy.firstName || null) : null
});

export const getShoppingList = async (householdId: string) => {
  const items = await prisma.shoppingListItem.findMany({
    where: { householdId },
    include: itemInclude,
    orderBy: { createdAt: 'asc' }
  });
  return items.map(mapItem);
};

export const addShoppingItems = async (
  householdId: string,
  userId: string,
  items: { ingredientId?: string; quantity?: string | number; unitId?: string | null; bought?: boolean }[]
) => {
  const valid = (items || []).filter((i) => i && typeof i.ingredientId === 'string' && i.ingredientId.trim() !== '');
  if (valid.length === 0) return { addedIds: [] as string[] };

  // De-duplicate the incoming payload by ingredientId (last wins).
  const byIngredient = new Map<string, typeof valid[number]>();
  valid.forEach((i) => byIngredient.set(i.ingredientId as string, i));
  const unique = Array.from(byIngredient.values());

  const existing = await prisma.shoppingListItem.findMany({
    where: { householdId, ingredientId: { in: unique.map((i) => i.ingredientId as string) } },
    select: { ingredientId: true }
  });
  const existingSet = new Set(existing.map((e) => e.ingredientId));
  const toAdd = unique.filter((i) => !existingSet.has(i.ingredientId as string));

  if (toAdd.length > 0) {
    await prisma.shoppingListItem.createMany({
      data: toAdd.map((i) => ({
        householdId,
        ingredientId: i.ingredientId as string,
        quantity: i.quantity === undefined || i.quantity === null || `${i.quantity}`.trim() === '' ? '1' : `${i.quantity}`,
        unitId: i.unitId || null,
        bought: !!i.bought,
        addedById: userId
      })),
      skipDuplicates: true
    });
  }

  return { addedIds: toAdd.map((i) => i.ingredientId as string) };
};

export const updateShoppingItem = async (
  householdId: string,
  ingredientId: string,
  data: { quantity?: string | number; unitId?: string | null; bought?: boolean }
) => {
  const existing = await prisma.shoppingListItem.findUnique({
    where: { householdId_ingredientId: { householdId, ingredientId } }
  });
  if (!existing) throw new Error('Shopping list item not found');

  const updateData: Record<string, unknown> = {};
  if (data.quantity !== undefined) {
    const q = `${data.quantity}`.trim();
    updateData.quantity = q === '' ? '1' : q;
  }
  if (data.unitId !== undefined) updateData.unitId = data.unitId || null;
  if (data.bought !== undefined) updateData.bought = !!data.bought;

  const updated = await prisma.shoppingListItem.update({
    where: { householdId_ingredientId: { householdId, ingredientId } },
    data: updateData,
    include: itemInclude
  });
  return mapItem(updated);
};

export const removeShoppingItem = async (householdId: string, ingredientId: string) => {
  await prisma.shoppingListItem.deleteMany({
    where: { householdId, ingredientId }
  });
  return true;
};

export const clearShoppingList = async (householdId: string) => {
  await prisma.shoppingListItem.deleteMany({ where: { householdId } });
  return true;
};
