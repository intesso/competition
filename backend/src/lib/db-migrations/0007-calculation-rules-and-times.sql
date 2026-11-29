-- Calculation building blocks per criteria and times per category, both part of the definition (master-data/*.csv).
-- Idempotent, applied by `npm run db:update` (src/lib/db-tools/update-db.ts) on existing databases.

-- How the judges of a criteria are combined. NULL: as the engine always did it by name
-- (criteria "speed" and "tripleUnders": bandwidth with tolerance 5, rounded up; all others: average, one decimal).
ALTER TABLE "Criteria" ADD COLUMN IF NOT EXISTS "criteriaAggregation" text NULL; -- average | bandwidth
ALTER TABLE "Criteria" ADD COLUMN IF NOT EXISTS "criteriaTolerance" real NULL;   -- bandwidth: how far two judges may be apart
ALTER TABLE "Criteria" ADD COLUMN IF NOT EXISTS "criteriaRounding" text NULL;    -- ceil | decimal1
-- How the sub criteria of one judge are combined is part of "subCriteriaDefinition" (subCriteriaAggregation: sum | max).

-- Length of a performance and, for the counted disciplines, the sound track with the start beep.
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "durationSeconds" real NULL;    -- time between start and end signal
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "sectionSeconds" real NULL;     -- relays: time per skipper (4 x 30 s: 30)
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "soundFile" text NULL;          -- path below the sounds folder
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "soundStartSeconds" real NULL;  -- position of the start beep in the sound file
