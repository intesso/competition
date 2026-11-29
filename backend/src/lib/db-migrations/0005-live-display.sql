-- Public live displays (beamers) of a tournament and the fields (locations) each of them shows.
-- "locations" is the ordered list of location names, e.g. ["F1", "F2", "F3", "F4"].
-- Idempotent: created on first use by the backend (src/live/displayRepository.ts), nothing to run by hand.
CREATE TABLE IF NOT EXISTS "LiveDisplay" (
  id uuid NOT NULL,
  "tournamentId" uuid NOT NULL,
  "displayKey" text NOT NULL,
  "displayName" text NOT NULL,
  "locations" jsonb NOT NULL,
  "createdAt" timestamp NULL,
  "createdBy" text NULL,
  "updatedAt" timestamp NULL,
  "updatedBy" text NULL,
  CONSTRAINT "LiveDisplayPK" PRIMARY KEY (id),
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"(id),
  CONSTRAINT "LiveDisplayTournamentKeyUnique" UNIQUE ("tournamentId", "displayKey")
);
