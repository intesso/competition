-- Which ruleset new tournaments are judged by is said, not guessed from the newest one: reading an event package
-- with a ruleset of its own does not change it.
-- Idempotent, applied by `npm run db:update` (src/lib/db-tools/update-db.ts) on existing databases.
ALTER TABLE "Ruleset" ADD COLUMN IF NOT EXISTS "current" boolean NOT NULL DEFAULT false;
-- a database from before: the newest ruleset was the current one
UPDATE "Ruleset" SET "current" = true
WHERE id = (SELECT id FROM "Ruleset" ORDER BY "createdAt" DESC NULLS LAST LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "Ruleset" WHERE "current");
