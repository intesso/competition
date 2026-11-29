-- A category that fits any sport: direction of the ranking, unit of the result, free attributes.
-- Idempotent, applied by `npm run db:update` (src/lib/db-tools/update-db.ts) on existing databases.

-- NULL or 'desc': the higher result wins (points, counted jumps). 'asc': the lower result wins (times).
-- It applies to the ranking of the category and to its records.
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "rankingDirection" text NULL;
-- what a result of the category is counted or measured in, e.g. "Sprünge", "s", "m" (NULL: points)
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "resultUnit" text NULL;
-- free attributes of the category as { name: value }, e.g. { "ageClass": "U16", "gender": "f" }
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "attributes" jsonb NULL;
-- the five fixed attributes come from rope skipping; other sports leave them empty and use "attributes"
ALTER TABLE "Category" ALTER COLUMN "competition" DROP NOT NULL;
ALTER TABLE "Category" ALTER COLUMN "group" DROP NOT NULL;
ALTER TABLE "Category" ALTER COLUMN "level" DROP NOT NULL;
ALTER TABLE "Category" ALTER COLUMN "type" DROP NOT NULL;
ALTER TABLE "Category" ALTER COLUMN "discipline" DROP NOT NULL;
