-- The registrations of the clubs for a tournament, as they come from the portal (shared/registration.ts), and what
-- the organiser adds to them: which category a part of a discipline is, and the start numbers of the teams.
-- Idempotent, applied by `npm run db:update` and `npm run db:setup`.
CREATE TABLE IF NOT EXISTS "Registration" (
  "tournamentId" uuid NOT NULL,
  "file" jsonb NOT NULL,                    -- RegistrationFile
  "mapping" jsonb NOT NULL,                 -- RegistrationMapping (src/registration/starts.ts)
  "importedAt" timestamp NOT NULL,
  "updatedAt" timestamp NULL,
  CONSTRAINT "RegistrationPK" PRIMARY KEY ("tournamentId"),
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"(id)
);
