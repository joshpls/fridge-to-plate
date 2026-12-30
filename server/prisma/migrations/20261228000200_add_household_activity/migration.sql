CREATE TYPE "HouseholdActivityType" AS ENUM (
  'HOUSEHOLD_CREATED',
  'HOUSEHOLD_RENAMED',
  'MEMBER_JOINED',
  'MEMBER_LEFT',
  'MEMBER_REMOVED',
  'ROLE_CHANGED',
  'INVITE_SENT',
  'RECIPE_SHARED',
  'RECIPE_PRIVATE',
  'STAPLE_ADDED',
  'STAPLE_REMOVED'
);

CREATE TABLE IF NOT EXISTS "HouseholdActivity" (
  "id" TEXT NOT NULL,
  "householdId" TEXT NOT NULL,
  "actorId" TEXT,
  "type" "HouseholdActivityType" NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HouseholdActivity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "HouseholdActivity_householdId_createdAt_idx"
  ON "HouseholdActivity"("householdId", "createdAt");

ALTER TABLE "HouseholdActivity"
  ADD CONSTRAINT "HouseholdActivity_householdId_fkey"
  FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HouseholdActivity"
  ADD CONSTRAINT "HouseholdActivity_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;