-- Rulesets with a version.
-- Idempotent, applied by `npm run db:update` (src/lib/db-tools/update-db.ts) on existing databases.

-- A ruleset is what a tournament is judged by: judging rules, criteria, categories and combinations. It belongs to
-- an organiser and has a version (e.g. the season). New rules for a season are a new version with rows of its own;
-- the old version stays as it was for the tournaments judged by it, so they can be calculated again.
CREATE TABLE IF NOT EXISTS "Ruleset" (
  id uuid NOT NULL,
  "organiserId" uuid NULL,
  "rulesetName" text NOT NULL,
  "rulesetVersion" text NOT NULL,
  "createdAt" timestamp NULL,
  "createdBy" text NULL,
  "updatedAt" timestamp NULL,
  "updatedBy" text NULL,
  CONSTRAINT "RulesetPK" PRIMARY KEY (id),
  CONSTRAINT "RulesetNameVersionUnique" UNIQUE ("rulesetName", "rulesetVersion"),
  FOREIGN KEY ("organiserId") REFERENCES "Organisation"(id)
);

-- Criteria belong to a judging rule and category combinations to a category, so they need no column of their own.
ALTER TABLE "JudgingRule" ADD COLUMN IF NOT EXISTS "rulesetId" uuid NULL REFERENCES "Ruleset"(id);
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "rulesetId" uuid NULL REFERENCES "Ruleset"(id);
ALTER TABLE "Combination" ADD COLUMN IF NOT EXISTS "rulesetId" uuid NULL REFERENCES "Ruleset"(id);
-- the version a tournament is judged by
ALTER TABLE "Tournament" ADD COLUMN IF NOT EXISTS "rulesetId" uuid NULL REFERENCES "Ruleset"(id);

-- names are unique within a ruleset (before: in the whole database)
ALTER TABLE "JudgingRule" DROP CONSTRAINT IF EXISTS "JudgingRuleNameUnique";
CREATE UNIQUE INDEX IF NOT EXISTS "JudgingRuleRulesetNameUnique" ON "JudgingRule" ("rulesetId", "judgingRuleName");
ALTER TABLE "Category" DROP CONSTRAINT IF EXISTS "CategoryNameUnique";
CREATE UNIQUE INDEX IF NOT EXISTS "CategoryRulesetNameUnique" ON "Category" ("rulesetId", "categoryName");
ALTER TABLE "Combination" DROP CONSTRAINT IF EXISTS "CombinationNameUnique";
CREATE UNIQUE INDEX IF NOT EXISTS "CombinationRulesetNameUnique" ON "Combination" ("rulesetId", "combinationName");
