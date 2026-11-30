# competition portal

The online part of the competition system: the responsible persons of the clubs (and their deputies) register
their club for a competition themselves, instead of filling in a spreadsheet and sending it by e-mail.

A project of its own in this repository. It runs online, with its own database; the scoring system (`backend`,
`frontend`) runs in the hall and reads what the portal collected as one file.

## what it does

**A club** (the responsible person or the deputy)

- logs in with a link sent to the e-mail address: no password
- keeps the address of the club and names its deputy
- keeps the **persons** of the club (athletes and judges): name, gender, date of birth, nationality, licence number.
  Entered once, they can be picked for every competition
- registers for a competition: **teams** per discipline with their members, **judges** with what they can be used
  for and for how long, and the **music** of the teams: one file per part of the discipline that brings music (the
  show of a show team, each freestyle of an ERSO team)
- sees what is still wrong with a team (too few members, too old for the age class, a person in two teams of one
  discipline) and submits the registration when nothing is open
- can change everything until the registration deadline and upload music until the music deadline

**The organiser**

- sets up clubs and invites their responsible persons
- sets up competitions: date, deadlines and what the competition asks for (age classes, disciplines with the size
  of a team, whether they are split by age, what a team shows (its parts) and for which of them it brings music,
  what judges can be used for)
- sees every registration, one row per club: participants, teams per discipline, judges, music, submitted or not
- corrects registrations after the deadline (withdrawals, replacements)
- downloads all registrations with the music as one zip file (`registration.json` and `music/…`), for the
  scoring system: read there under `/admin/registration` (see "registrations of the clubs" in
  [DATA_MANAGEMENT.md](../DATA_MANAGEMENT.md))

The age class of a team follows from its oldest member and the year of the competition. A team may start in an
older class, not in a younger one.

## try it

Needs Docker. In this folder:

```sh
cp .env.example .env
# in .env: DB_PASSWORD=<something>, PORTAL_ORGANISERS=<your e-mail address>, DEV_SHOW_LOGIN_LINK=true
docker compose up -d --build
```

Open http://localhost:8090 and log in with the address of `PORTAL_ORGANISERS`. With `DEV_SHOW_LOGIN_LINK=true`
the page shows the login link instead of sending it. Never set that on a portal others can reach.

## develop

Node 24 or newer (it runs the TypeScript files as they are) and a PostgreSQL database.

```sh
npm install
export DATABASE_URL=postgres://user:password@localhost:5432/portal
export PORTAL_ORGANISERS=me@example.org DEV_SHOW_LOGIN_LINK=true
npm run build        # the pages (web/dist), served by the server
npm start            # http://localhost:8090; creates its tables at the start
npm run dev          # the server, started again when a file changes
npm run dev:web      # the pages with hot reload on http://localhost:5180 (needs the server)
npm run typecheck
PORTAL_TEST_DATABASE_URL=postgres://user:password@localhost:5432/portal_test npm test
```

`npm test` empties the database of `PORTAL_TEST_DATABASE_URL`. Without that variable only the tests that need no
database run.

```
server/           the API (Koa, PostgreSQL)
  schema.sql      the tables, applied at every start
  access.ts       who may see and change what: every route asks here
  auth.ts         login links and sessions
  routes.ts       the API
web/              the pages (React, MUI, Vite)
../shared/        the format of a registration and its rules, and the zip module: also used by the scoring system
```

## settings

See `.env.example`: `PUBLIC_URL`, `PORTAL_NAME`, `PORTAL_ORGANISERS`, `SMTP_URL`, `MAIL_FROM`, `DATABASE_URL`,
`FILES_DIR` (the music files), `PORT`.

## who sees what

The portal holds personal data, much of it of minors. What protects it:

- A club sees and changes only its own data; for its contacts another club does not exist (the answer is 404).
  The organisers (`PORTAL_ORGANISERS`) see everything.
- Login is a link by e-mail, valid once and for 30 minutes. The session is a cookie that scripts cannot read. Of
  links and sessions only a hash is stored. Asking for a link answers the same whether the address is known or not,
  and is limited per address and per caller.
- A change is only accepted from a page of the portal itself (a header another site cannot send).
- The registration file for the scoring system holds the registered persons without their e-mail addresses.
- Music files are stored under a random name and only given to the club they belong to and the organiser.

Not built yet, and needed before clubs use it: https and the hosting itself, e-mail sending set up with a real
address, backups of the database and the files, a text about data protection for the clubs, deleting the data of a
competition after it.

## not built yet

- slots and fields and the use of the judges as a suggestion (the scoring system reads the registrations, numbers
  the teams and gives a plan to fill in; filling it in is still done in a spreadsheet)
- which members of a team show which part (the pair of a pair freestyle)
- single competitions (a registration per athlete and discipline instead of teams)
- reminders by e-mail for missing entries
- taking over the persons and teams of the last competition
- other languages than German on the pages
