-- Which screen the public live displays show for the performances of a judging rule, per tournament
-- (see backend/src/live/screens.ts for the screens). No row: the default of the judging rule.
-- Idempotent: created on first use by the backend (src/live/displayRepository.ts), nothing to run by hand.
CREATE TABLE IF NOT EXISTS "LiveScreen" (
  id uuid NOT NULL,
  "tournamentId" uuid NOT NULL,
  "judgingRuleId" uuid NOT NULL,
  "screen" text NOT NULL,
  "createdAt" timestamp NULL,
  "createdBy" text NULL,
  "updatedAt" timestamp NULL,
  "updatedBy" text NULL,
  CONSTRAINT "LiveScreenPK" PRIMARY KEY (id),
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"(id),
  FOREIGN KEY ("judgingRuleId") REFERENCES "JudgingRule"(id),
  CONSTRAINT "LiveScreenTournamentRuleUnique" UNIQUE ("tournamentId", "judgingRuleId")
);
