# System Architecture

> communicated with diagrams

## Hardware Setup

![Hardware System Setup](./docs/diagrams/Hardware-System-Setup.drawio.svg)

- Wireless (5 GHz)
- Tablets for Judges
- Notebook / Tablet for Speaker, Judgment-Office
- Monitors / Beamer for Spectators


## Domain Map

![Domain Map](./docs/diagrams/Domain-Map.drawio.svg)


## Entity Relationship Diagram

![Entity Relationship Diagram](./docs/diagrams/Entity-Relationship-Diagram.drawio.svg)

The colors are the contexts the tables belong to:

- **People Context**: persons, clubs, athletes and judges, independent of a tournament.
- **Tournament Context**: a tournament with its plan (slots, locations, performances), its queue and its public live displays (`LiveDisplay`, `LiveScreen`).
- **Judging Context (master data)**: the definition a tournament is judged by: judging rules, criteria, categories, combinations and the Swiss records per category (`CompetitionRecord`). It is loaded from the csv files in `backend/src/lib/db-migrations/master-data`; a record set during a tournament is added to `CompetitionRecord` with its tournament and performance.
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
- Today the data of Rope Skipping Swiss is still in this repository and has to move out: `master-data/*.csv`, `dummy-data/Tournament_*.csv`, `CompetitionRecord.csv`, the postman test collections and `frontend/src/lib/reportDefinitions.ts` (definitions in code, needs a build). The tournament plans and the record list hold names of real persons, and the repository is public.

**Ruleset and records**

- The ruleset gets a version, and a tournament is bound to the version it was judged by. Today the definitions are global and `npm run db:update` changes them in place, so an earlier tournament is recalculated with the current criteria weights and calculation rules (the weights of the sub criteria are stored with each raw point).
- Records are kept in **record lists** with a name and an organiser (Swiss records, records of a cup). A tournament names the lists that apply to it. Today the table `CompetitionRecord` has no list and the frontend says "Schweizer Rekord".
- The tests of a package are data: raw points per judge in, expected points and ranks out. They run against the calculation engine without a database and are the acceptance of a ruleset before the event.

**Running it**

- On site, offline, stays the main way for the championships: one scoring computer in the hall, judges, displays and sound desk in its WLAN.
- The app and PostgreSQL are packed as one container image, so that any notebook (Linux, Mac, Windows) can be the scoring computer. PostgreSQL stays the database on site and in the cloud, so there is one SQL dialect.
- A spare computer gets a backup after every slot and takes over under the same host name, so the tablets do not have to be changed. Today the tablets use a fixed IP address.
- The same image can run in the cloud (Azure, account of Rope Skipping Swiss), for events with a reliable connection. The live state is in memory, so it runs as exactly one instance.

**Online portal**

- A part of its own that only runs online, built on the tables of the People Context: clubs with a responsible person and a deputy, athletes, teams, registrations per category, music upload, deadlines and reminders by e-mail.
- From the registrations come the start list and the tournament plan, and from those the event package for the scoring computer. The uploaded music ends up where the sound desk expects it.
- It needs a login for clubs and organisers. Today the backend has none (`?admin=true`), which is fine in a closed WLAN and not on the internet.
- Personal data of athletes (age, nationality, many of them minors) is only visible to the own club and the organiser.

**Open decisions**

- how a package looks in detail (folder layout, formats) and where organisers keep it
- container only, or also a package that brings Node and PostgreSQL along for notebooks without Docker (not checked on Windows)
- the kind of login (link by e-mail, or the directory that exists in Azure) and the Azure region
- whether the names in the history of this public repository are removed
