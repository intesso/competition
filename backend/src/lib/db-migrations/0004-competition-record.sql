-- Swiss records (Schweizer-Rekorde) per category and record group.
-- A category can have more than one record group, e.g. ERSO open: "ERSO OPEN (mixed)" and "ERSO Female".
-- The current record of a group is the row with the highest recordValue; older rows stay as history.
-- Rows with tournamentId / performanceId were set (confirmed) during a tournament in this system.
-- Idempotent: also applied by `npm run db:records` (src/lib/db-tools/competition-records.ts).
CREATE TABLE IF NOT EXISTS "CompetitionRecord" (
  id uuid NOT NULL,
  "categoryId" uuid NOT NULL,
  "recordName" text NOT NULL,
  "recordGroup" text NOT NULL,
  "recordCondition" text NULL,
  "recordValue" real NOT NULL,
  "recordUnit" text NOT NULL,
  "teamName" text NULL,
  "clubName" text NULL,
  "athletes" text NULL,
  "eventName" text NOT NULL,
  "tournamentId" uuid NULL,
  "performanceId" uuid NULL,
  "createdAt" timestamp NULL,
  "createdBy" text NULL,
  "updatedAt" timestamp NULL,
  "updatedBy" text NULL,
  CONSTRAINT "CompetitionRecordPK" PRIMARY KEY (id),
  FOREIGN KEY ("categoryId") REFERENCES "Category"(id),
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"(id),
  FOREIGN KEY ("performanceId") REFERENCES "Performance"(id),
  CONSTRAINT "CompetitionRecordPerformanceGroupUnique" UNIQUE ("performanceId", "recordGroup")
);
