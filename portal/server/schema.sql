-- The tables of the portal. Every statement can be applied again: the program applies this file at every start.

-- who can log in: the contacts of the clubs and the organisers
CREATE TABLE IF NOT EXISTS "Account" (
  id uuid PRIMARY KEY,
  "email" text NOT NULL UNIQUE,            -- lower case
  "name" text NOT NULL DEFAULT '',
  "organiser" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "lastLoginAt" timestamptz
);

-- the link sent by e-mail: valid once and for a short time; only its hash is stored
CREATE TABLE IF NOT EXISTS "LoginToken" (
  "tokenHash" text PRIMARY KEY,
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz
);

CREATE TABLE IF NOT EXISTS "Session" (
  "idHash" text PRIMARY KEY,
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "Club" (
  id uuid PRIMARY KEY,
  "clubName" text NOT NULL UNIQUE,
  "street" text,
  "zipCode" text,
  "city" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz
);

-- the responsible person of a club and the deputy: the accounts that may work on the data of the club
CREATE TABLE IF NOT EXISTS "ClubContact" (
  "clubId" uuid NOT NULL REFERENCES "Club"(id) ON DELETE CASCADE,
  "role" text NOT NULL CHECK ("role" IN ('responsible', 'deputy')),
  "accountId" uuid NOT NULL REFERENCES "Account"(id),
  PRIMARY KEY ("clubId", "role")
);

-- athletes and judges of a club
CREATE TABLE IF NOT EXISTS "Person" (
  id uuid PRIMARY KEY,
  "clubId" uuid NOT NULL REFERENCES "Club"(id),
  "firstName" text NOT NULL,
  "lastName" text NOT NULL,
  "gender" text CHECK ("gender" IN ('f', 'm', 'x')),
  "birthDate" date NOT NULL,
  "nationality" text NOT NULL,             -- ISO 3166-1 alpha-2
  "licenceNumber" text,
  "email" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz
);
CREATE INDEX IF NOT EXISTS "PersonClub" ON "Person" ("clubId");

-- a competition clubs register for; "definition" is an EventDefinition (shared/registration.ts)
CREATE TABLE IF NOT EXISTS "Event" (
  id uuid PRIMARY KEY,
  "eventName" text NOT NULL UNIQUE,
  "eventDate" date NOT NULL,
  "registrationDeadline" date NOT NULL,    -- the last day the clubs can change teams and judges
  "musicDeadline" date,                    -- the last day music can be uploaded; null: the day of the competition
  "definition" jsonb NOT NULL,
  "published" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz
);

CREATE TABLE IF NOT EXISTS "Team" (
  id uuid PRIMARY KEY,
  "eventId" uuid NOT NULL REFERENCES "Event"(id),
  "clubId" uuid NOT NULL REFERENCES "Club"(id),
  "discipline" text NOT NULL,
  "teamName" text NOT NULL,
  "ageClass" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz,
  UNIQUE ("eventId", "discipline", "teamName")
);
CREATE INDEX IF NOT EXISTS "TeamEventClub" ON "Team" ("eventId", "clubId");

CREATE TABLE IF NOT EXISTS "TeamMember" (
  "teamId" uuid NOT NULL REFERENCES "Team"(id) ON DELETE CASCADE,
  "personId" uuid NOT NULL REFERENCES "Person"(id),
  "position" int NOT NULL DEFAULT 0,
  PRIMARY KEY ("teamId", "personId")
);

CREATE TABLE IF NOT EXISTS "JudgeEntry" (
  "eventId" uuid NOT NULL REFERENCES "Event"(id),
  "personId" uuid NOT NULL REFERENCES "Person"(id),
  "clubId" uuid NOT NULL REFERENCES "Club"(id),
  "skills" jsonb NOT NULL DEFAULT '[]',
  "availability" text CHECK ("availability" IN ('half', 'full')),
  "remark" text,
  PRIMARY KEY ("eventId", "personId")
);

-- the music of a team for one part of its discipline (its show, one of its freestyles): the file is in the files
-- folder under "storedName"
CREATE TABLE IF NOT EXISTS "Music" (
  "teamId" uuid NOT NULL REFERENCES "Team"(id) ON DELETE CASCADE,
  "part" text NOT NULL,
  "fileName" text NOT NULL,
  "storedName" text NOT NULL,
  "bytes" int NOT NULL,
  "uploadedAt" timestamptz NOT NULL DEFAULT now(),
  "uploadedBy" uuid REFERENCES "Account"(id),
  PRIMARY KEY ("teamId", "part")
);

-- a club said that its registration for a competition is complete
CREATE TABLE IF NOT EXISTS "Submission" (
  "eventId" uuid NOT NULL REFERENCES "Event"(id),
  "clubId" uuid NOT NULL REFERENCES "Club"(id),
  "submittedAt" timestamptz NOT NULL DEFAULT now(),
  "submittedBy" uuid REFERENCES "Account"(id),
  PRIMARY KEY ("eventId", "clubId")
);
