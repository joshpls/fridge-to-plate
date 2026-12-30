CREATE TABLE IF NOT EXISTS "ShoppingListItem" (
  "id" TEXT NOT NULL,
  "householdId" TEXT NOT NULL,
  "ingredientId" TEXT NOT NULL,
  "quantity" TEXT NOT NULL DEFAULT '1',
  "unitId" TEXT,
  "bought" BOOLEAN NOT NULL DEFAULT false,
  "addedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShoppingListItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ShoppingListItem_householdId_ingredientId_key"
  ON "ShoppingListItem"("householdId", "ingredientId");
CREATE INDEX IF NOT EXISTS "ShoppingListItem_householdId_idx"
  ON "ShoppingListItem"("householdId");

ALTER TABLE "ShoppingListItem"
  ADD CONSTRAINT "ShoppingListItem_householdId_fkey"
  FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShoppingListItem"
  ADD CONSTRAINT "ShoppingListItem_ingredientId_fkey"
  FOREIGN KEY ("ingredientId") REFERENCES "Ingredient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShoppingListItem"
  ADD CONSTRAINT "ShoppingListItem_unitId_fkey"
  FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShoppingListItem"
  ADD CONSTRAINT "ShoppingListItem_addedById_fkey"
  FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
