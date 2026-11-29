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