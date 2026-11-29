-- The report definitions of a ruleset: titles and names of categories, combinations and criteria, the order of the
-- columns in the rankings, the order in which the categories decide between equal combination ranks, and the
-- mixed categories. As long as a ruleset has no row, the definitions built into the program are used
-- (frontend/src/lib/reportDefinitions.ts).
-- Idempotent, applied by `npm run db:update` (src/lib/db-tools/update-db.ts) on existing databases.
CREATE TABLE IF NOT EXISTS "ReportDefinition" (
  "rulesetId" uuid NOT NULL,
  "definitions" jsonb NOT NULL,
  "createdAt" timestamp NULL,
  "createdBy" text NULL,
  "updatedAt" timestamp NULL,
  "updatedBy" text NULL,
  CONSTRAINT "ReportDefinitionPK" PRIMARY KEY ("rulesetId"),
  FOREIGN KEY ("rulesetId") REFERENCES "Ruleset"(id)
);
