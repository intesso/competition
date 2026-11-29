-- Organisations, organiser and host of a tournament, record lists.
-- Idempotent, applied by `npm run db:update` (src/lib/db-tools/update-db.ts) on existing databases.

-- An organisation is a club, a federation or another body that organises competitions. The table "Club" becomes
-- the organisation table: a club is an organisation that takes part in one competition and hosts another.
-- The columns "clubId" of "Person" and "Performance" keep their name: there the organisation is the club.
DO $$
BEGIN
  IF to_regclass('"Organisation"') IS NULL AND to_regclass('"Club"') IS NOT NULL THEN
    ALTER TABLE "Club" RENAME TO "Organisation";
    ALTER TABLE "Organisation" RENAME COLUMN "clubName" TO "organisationName";
    ALTER TABLE "Organisation" RENAME CONSTRAINT "ClubPK" TO "OrganisationPK";
    ALTER TABLE "Organisation" RENAME CONSTRAINT "ClubNameUnique" TO "OrganisationNameUnique";
  END IF;
END $$;
ALTER TABLE "Organisation" ADD COLUMN IF NOT EXISTS "organisationKind" text NOT NULL DEFAULT 'club'; -- club | federation | other

-- The organiser owns the tournament, its ruleset and its record lists (a federation, a cup organisation).
-- The host carries out the tournament at its venue, typically a club.
ALTER TABLE "Tournament" ADD COLUMN IF NOT EXISTS "organiserId" uuid NULL REFERENCES "Organisation"(id);
ALTER TABLE "Tournament" ADD COLUMN IF NOT EXISTS "hostId" uuid NULL REFERENCES "Organisation"(id);

-- Records are kept in lists, e.g. the Swiss records or the records of a cup. A list belongs to an organiser
-- (NULL: to nobody in particular, it applies to every tournament). "recordLabel" is how one record of the list
-- is called where a new one is announced, e.g. "Schweizer Rekord".
CREATE TABLE IF NOT EXISTS "RecordList" (
  id uuid NOT NULL,
  "organiserId" uuid NULL,
  "recordListName" text NOT NULL,
  "recordLabel" text NOT NULL,
  "createdAt" timestamp NULL,
  "createdBy" text NULL,
  "updatedAt" timestamp NULL,
  "updatedBy" text NULL,
  CONSTRAINT "RecordListPK" PRIMARY KEY (id),
  CONSTRAINT "RecordListNameUnique" UNIQUE ("recordListName"),
  FOREIGN KEY ("organiserId") REFERENCES "Organisation"(id)
);
ALTER TABLE "CompetitionRecord" ADD COLUMN IF NOT EXISTS "recordListId" uuid NULL REFERENCES "RecordList"(id);
-- one confirmed record per performance, record group and list (before: per performance and record group)
ALTER TABLE "CompetitionRecord" DROP CONSTRAINT IF EXISTS "CompetitionRecordPerformanceGroupUnique";
CREATE UNIQUE INDEX IF NOT EXISTS "CompetitionRecordPerformanceGroupListUnique"
  ON "CompetitionRecord" ("performanceId", "recordGroup", "recordListId");
