# System Architecture

> communicated with diagrams

## Hardware Setup

![Hardware System Setup](./docs/diagrams/Hardware-System-Setup.drawio.svg)

- Wireless (5 GHz)
- Tablets for Judges
- Notebook / Tablet for Speaker, Judgment-Office
- Spare computer: a second notebook that gets the state after every slot and takes over the address of the scoring computer when that fails (see "spare computer" in [DATA_MANAGEMENT.md](./DATA_MANAGEMENT.md); not in the diagram)
- Monitors / Beamer for Spectators


## Domain Map

![Domain Map](./docs/diagrams/Domain-Map.drawio.svg)


## Entity Relationship Diagram

![Entity Relationship Diagram](./docs/diagrams/Entity-Relationship-Diagram.drawio.svg)

The colors are the contexts the tables belong to:

- **People Context**: persons, organisations (clubs, federations and other organisers), athletes and judges, independent of a tournament.
- **Tournament Context**: a tournament with its organiser and its host (both an `Organisation`), its plan (slots, locations, performances), its queue and its public live displays (`LiveDisplay`, `LiveScreen`).
- **Judging Context (master data)**: the definition a tournament is judged by, as a version of a ruleset (`Ruleset`): judging rules, criteria, categories, combinations and the records per category (`CompetitionRecord`), kept in record lists (`RecordList`, e.g. the Swiss records). The definitions are loaded from the csv files in `backend/src/lib/db-migrations/master-data`, the records from the file of the organiser; a record set during a tournament is added to `CompetitionRecord` with its tournament and performance.
- **Raw Result Context**: what the judges enter (`RawPoint`), one row per performance, judge and criteria. Nothing in it is calculated.
- **Rank Context (calculation)**: what is calculated from the raw results: category points, category ranks and combination ranks.


## System Overview

![Domain Map](./docs/diagrams/System-Overview.drawio.svg)


## Calculation High Level Flow

![Domain Map](./docs/diagrams/Calculation-Flow.drawio.svg)


## Target Picture (planned)

> Where the system is heading. Dashed parts are planned and not built yet; the requirements behind it are in [REQUIREMENTS.md](./REQUIREMENTS.md).

![Target Picture](./docs/diagrams/Target-Architecture.drawio.svg)

**Core and event package**

- This repository is the general core: program, database schema, calculation engine and an example event with invented data.
- Everything that belongs to an organiser and one competition is an **event package** outside of this repository, one per championship or cup: the ruleset of the season (judging rules, criteria, categories, combinations), the tournament plan, the record lists, the tests per category and discipline, sound and settings.
- The system imports a package before the event and exports raw points, results and new records after it. The export goes back to the organiser.
- Since November 2026 the tournament plans and the record list of Rope Skipping Swiss are with the organiser, outside of this repository, and their names of persons are removed from its history (see "data of the organiser" in [DATA_MANAGEMENT.md](./DATA_MANAGEMENT.md)).
- Still in this repository and to move out: the ruleset of Rope Skipping Swiss (`master-data/*.csv`), the postman test collections and `frontend/src/lib/reportDefinitions.ts` (definitions in code, needs a build).

**Organisations: organiser and host**

- A competition has an **organiser** and a **host**. The organiser owns the competition, its ruleset and its record lists (a federation, a cup organisation). The host carries out one competition at its venue, typically a club.
- Both are the same kind of entry, an **organisation**: a club is an organisation that takes part in one competition and hosts another. The table `Organisation` (the former `Club`) has a kind (club, federation, other), and a tournament names its organiser and its host (`/admin/organisations`). In the tournament plan and the rankings the organisation of a performance is still called the club (`clubId`, `clubName`).

**A general model**

The system is meant for any sport that is judged, counted or measured (rope skipping, athletics, artistic gymnastics …). The principle is there: how points are calculated is named as building blocks in the definition, not in the code. What is missing for other sports:

| What | Today | Needed |
| --- | --- | --- |
| direction of the ranking | per category (`rankingDirection`): the higher result wins, or the lower one (times); also for records | done |
| equal results | share a rank | rules per category (e.g. the second best attempt) |
| combining the judges | average, bandwidth | also: drop the highest and the lowest |
| measured values | points; a category can name the unit of its result (`resultUnit`), it is not shown anywhere yet | time, distance, height with their own precision and format |
| attributes of a category | free attributes (`attributes`); the five columns from rope skipping (competition, group, level, type, discipline) are optional | done |
| rounds | none | heats and finals |
| team results | weighted sum of categories | the best n of m |

The direction of the ranking, the unit and free attributes are part of the data model since package 2. Rounds, team results, rules for equal results and more ways to combine judges wait until an organiser needs them. The rules of other sports have to be checked with someone from that sport before they are built.

**Ruleset and records**

- The ruleset has versions (`Ruleset`), and a tournament is bound to the version it is judged by. A new version (`npm run ruleset:new-version`) is a copy with ids of its own; from then on the csv files are the new version and the old one stays as it was, so an earlier tournament is recalculated with the criteria weights and calculation rules that applied to it (the weights of the sub criteria are stored with each raw point anyway). Within a version `npm run db:update` still changes the definitions in place. Records follow their category through the versions by its name.
- Records are kept in **record lists** with a name, the label of one record ("Schweizer Rekord", shown where a new record is announced) and an organiser (Swiss records, records of a cup). The lists of the organiser of a tournament apply to it, and the lists that belong to nobody; a tournament without an organiser is compared with every list. Built: `RecordList`, `/admin/records`.
- The tests of a package are data: what the judges enter per category in, expected points out (`backend/src/judging/rulesetTests.ts`, csv or JSON). They run through the calculation engine with the definitions of the ruleset and without touching a tournament, on `/admin/ruleset` and when a package is read, and are the acceptance of a ruleset before the event. Expected ranks over several performances are not part of them yet.
- One ruleset is marked as the current one (`Ruleset.current`): new tournaments get it. It is set explicitly, so that reading the package of another organiser does not change the rules of the next tournament.

**Data model of package 2**

- `Organisation` (from `Club`): name, kind (club, federation, other), address. Built.
- `Tournament`: organiser and host (both an organisation) and the version of the ruleset it is judged by. Built.
- `Ruleset` (built): belongs to an organiser, has a name and a version (season). Judging rules, categories and combinations belong to one ruleset; their names are unique within it. A change of the rules for a new season is a new version, the old one stays for the tournaments judged by it. `ReportDefinition` holds the names, titles and orders of its rankings as one JSON document.
- `RecordList` (built): belongs to an organiser, has a name and the label shown for a new record. A record belongs to one list.
- `Category` (built): direction of the ranking, unit of the result, free attributes.
- `Registration` (built): the registrations of the clubs for a tournament as the portal exported them, with the mapping of parts to categories and the start numbers of the teams.

**Managing instead of importing**

- What is read from Excel/CSV today (ruleset, tournament plan, report definitions) is managed in the system. Updates through csv were painful: the plan import adds and updates by name but never removes, the ruleset needs `npm run db:update` and a restart, the report definitions need a build.
- Excel/CSV is uploaded in the administration with a preview of what is new, what changes and what is dropped; it is applied all or nothing. Single entries are edited directly. Changes to performances that are already judged are shown and need a confirmation. The state can be exported back to Excel/CSV.
- Built for the tournament plan (`/admin/plan`, `backend/src/tournament/plan.ts`): a csv file with a preview, one transaction, single performances, export as csv. The ruleset is read the same way (`/admin/ruleset`, `backend/src/judging/definitions.ts`): the preview is the update of `npm run db:update`, rolled back. The report definitions are stored per ruleset as one JSON file (`backend/src/judging/reportDefinitions.ts`); a ruleset without its own uses the ones built into the program.

**Running it**

- On site, offline, stays the main way for the championships: one scoring computer in the hall, judges, displays and sound desk in its WLAN.
- The app is a container image and runs with PostgreSQL in a second container (`Dockerfile`, `docker-compose.yml`), so that any notebook with Docker (Linux, Mac, Windows) can be the scoring computer. PostgreSQL stays the database on site and in the cloud, so there is one SQL dialect. Built; the start creates the tables of an empty database and brings an existing one up to date (`npm run db:setup`).
- After every slot the whole database goes into one file, a **snapshot** (`backend/src/snapshot`): every table as the JSON PostgreSQL writes and reads itself, restored in one transaction. It is written to a folder and sent to a spare computer, which replaces its database by it. Built (`/admin/backup`).
- The spare computer takes over under the address (or name) of the scoring computer, so no device has to be changed: the pages talk to the computer they were loaded from. Once it is used itself it refuses further snapshots, so a scoring computer that comes back cannot set it back. Only a computer started as a spare (`ACCEPT_SNAPSHOTS=true`) lets its data be replaced at all; there is no login yet (package 7).
- What a spare computer does not have: the raw points of the running slot that were sent after the last snapshot (the judges send again) and the live state in memory (interim counts of a running speed discipline).
- The same image can run in the cloud (Azure, account of Rope Skipping Swiss), for events with a reliable connection. The live state is in memory, so it runs as exactly one instance.

**Online portal**

- A project of its own in this repository (`portal`, see [portal/README.md](./portal/README.md)) that only runs online, with a database of its own: clubs with a responsible person and a deputy, the persons of a club (athletes, judges), competitions, teams per discipline, judges, music, deadlines. First part built; reminders by e-mail are open.
- The repository holds several projects side by side: `backend` and `frontend` (scoring on site), `portal` (online) and `shared` (what both use). Every project installs and runs on its own, so the installation on the scoring computer and its container are as before. The scripts in the `package.json` at the root run them from one place.
- What a competition asks for is data of the organiser and not code: age classes (by the age reached in the year of the competition), disciplines with the size of a team, whether they are split by age and bring music, and what judges can be used for (`EventDefinition` in `shared/registration.ts`). The example is a team championship in rope skipping; a gymnastics or athletics meeting is another definition.
- The portal and the scoring system meet in one file: the registration (`shared/registration.ts`, `competition-registration`), with clubs, persons, teams and judges, exported by the organiser. From it come the start list and the tournament plan, and from those the event package for the scoring computer; the uploaded music ends up where the sound desk expects it. Built in the scoring system (`backend/src/registration`, `/admin/registration`): the file is read for a tournament and stored as it came (`Registration`); the organiser maps what a team shows to the categories of the ruleset and numbers the teams; teams and starts follow from that every time. A start becomes a performance when the plan gives it a slot and a field, so the plan stays the one place that says what happens when; a start that gets planned gets the music of its team. Slots and fields are suggested (`backend/src/registration/schedule.ts`): the programme is a list of blocks the organiser orders, a block says which parts it holds and how many fields are used at the same time, and its starts fill slot after slot without two teams that share a person in one slot. The suggestion is applied through the plan (a preview first, the judges of a start stay), and never rearranges a plan with judged starts. The judges of the planned starts are suggested as well (`backend/src/registration/judges.ts`): per block a panel (so many judges per criteria, from the registered judges with a skill), the devices shared by the fields of a slot in a fixed order, and for every slot the persons: who sat at a device stays, who is about to start is left free, then who has judged least, a judge of another club first. It is a greedy draft, not a roster that weighs every wish. Open: breaks and warm-up times, rest between two starts of a team, the wishes the judges write as remarks.
- A team of a discipline shows several things (`parts`: a show team two speed relays and its show, an ERSO team two relays and three freestyles), each of them one category of the ruleset per age class, some with music. The registration names the parts; the mapping to categories belongs to the tournament, because the ruleset lives in the scoring system and the portal does not know it.
- Login is a link by e-mail (no passwords to keep or to lose; the contacts of the clubs change every year). The scoring system itself still has no login (`?admin=true`), which is fine in a closed WLAN and not on the internet.
- Personal data of athletes (date of birth, nationality, many of them minors) is only visible to the own club and the organiser. Who may see and change what is decided in one place (`portal/server/access.ts`) and tested against a database with two clubs.

**Open decisions**

- where organisers keep their packages (the layout and the formats are decided: `DATA_MANAGEMENT.md`, "event package", and `examples/example-cup`)
- container only, or also a package that brings Node and PostgreSQL along for notebooks without Docker (the container is not tried on Windows and Linux yet)
- whether the images are published (e.g. in the registry of GitHub), so that a computer does not have to build them
- where the portal runs (Azure, account of Rope Skipping Swiss: region, address, e-mail sending) and how the website of the federation links to it; login is a link by e-mail, the directory that exists in Azure could be added for the organisers
- whether the portal serves one organiser (as built: the organisers of an installation see every club) or several organisers side by side
- who owns the private repository with the data of Rope Skipping Swiss

**Work packages**

| No | Package | State |
| --- | --- | --- |
| 1 | data of real competitions with names of persons out of the public repository and its history | done (November 2026) |
| 2 | data model: organisations (organiser, host), ruleset with version, record lists, general category | done |
| 3 | managing the tournament plan | done: csv file with preview, single performances, export (`/admin/plan`); reading an Excel file directly is open |
| 4 | managing the ruleset and the report definitions | ruleset: csv files with a preview, applied without restart, export; report definitions per ruleset as a JSON file, without a build (`/admin/ruleset`); open: editing single definitions in a form |
| 5 | event package: export, import, example event, tests per category | done: export as a zip file (`/admin/plan`), reading a whole package with a preview, all or nothing (`/admin/package`, `backend/src/eventPackage`), the example event (`examples/example-cup`), tests per category (`/admin/ruleset`); open: expected ranks in the tests, the data of Rope Skipping Swiss as packages in their own repository |
| 6 | portability: container, backup after every slot, spare computer | built: container with app and database, snapshot after every slot into a folder and to a spare computer, restore (`/admin/backup`), rehearsed with two containers on one Mac; open: the rehearsal with two notebooks and the tablets in the WLAN of the hall, Windows and Linux, before the Einzel SM on 20 March 2027 (Team SM: 27 November 2027) |
| 7 | login and roles | portal: login by a link sent by e-mail, organisers and club contacts (responsible, deputy) with rights per club; open: a login for the administration of the scoring system |
| 8 | online portal for the clubs | built: `portal` (clubs and contacts, persons, competitions defined by the organiser, teams with age classes, judges, music per part, submitting, overview, registrations with music as one file) and reading it in the scoring system (`/admin/registration`: mapping to categories, start numbers, plan to fill in, music at the starts); start numbers, slots, fields and judges as a suggestion; open: single competitions, reminders, hosting |
| 9 | running on Azure | |
