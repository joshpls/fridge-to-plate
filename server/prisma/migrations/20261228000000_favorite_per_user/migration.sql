-- Favorites are per-user; household scoping was never enforced and is removed.
ALTER TABLE "Favorite" DROP COLUMN IF EXISTS "householdId";