# Data Management

> This is a quick overview of how to deal with data (input data, db, backup/restore)



## source files for definitions

- `google sheet` or `excel` files for definitions (example: https://docs.google.com/spreadsheets/d/1Ax-EIuKVjAHVa0QG8diFmNAYTSgnSU8DpqN1bcepXhg/edit?usp=sharing)

    rope-skipping Competition folder: https://drive.google.com/drive/folders/1nqsbfqPq71v_VZ8rc1NEBC53z-l4YrJj

- the report definitions (names, titles and orders of the rankings): one JSON file per ruleset, managed under `/admin/ruleset` (see "report definitions"). A ruleset without its own uses the ones built into the program, [./frontend/src/lib/reportDefinitions.ts](./frontend/src/lib/reportDefinitions.ts)


## data of the organiser (not in this repository)

Tournament plans and record lists of real competitions hold names of persons (athletes, judges). They belong to
the organiser and are kept in a folder of their own outside of this public repository, e.g. next to it:

```
competition/                          <- this repository
competition-ropeskipping-swiss/       <- data of the organiser (private)
    events/2026-team-sm/Tournament_TeamSM26.csv
    events/2026-team-sm/Tournament_TeamSM26.json
    records/CompetitionRecord.csv
```

- `.gitignore` keeps `Tournament*` files in `dummy-data` (except the two test tournaments) and
  `master-data/CompetitionRecord.csv` out of this repository, so they cannot be committed by mistake.
- The test tournaments (`Tournament_SingleTest`, `Tournament_TeamTest`) and
  `master-data/CompetitionRecord.example.csv` only hold invented names.
- The definitions (`master-data/*.csv`: judging rules, criteria, categories, combinations) hold no names and are
  still part of this repository.


## data at runtime (input and output data)

- the data is stored in the postgresql database. you can use any postgres db tool e.g. dbeaver.
- the report definitions of a ruleset are in the database too, once they were stored under `/admin/ruleset`; until then the ones in the code are used ([./frontend/src/lib/reportDefinitions.ts](./frontend/src/lib/reportDefinitions.ts)).
- the RawPoints at runtime are additionally stored in json files in order to have a backup, if something would happen to the db. with the master-data and the RawPoints, all the Results can be recalculated.




# what to do when

**planning the tournament**

1. if master data has changed (change in categories etc.) -> follow: import master data
2. upload the new tournament -> follow: import tournament data


**just before the tournament**

1. update the current tournament: [backend/.env](backend/.env) 

    ```sh
    # get `tournamentName`s
    curl --location 'http://192.168.77.21:8080/api/tournaments' 
    CURRENT_TOURNAMENT=<name of the current tournament> # must correspond with one of the listed tournamentName
    ```

2. empty the backup folder (delete all json files, but leave the empty folder): [backend/backup](backend/backup)

3. delete all "runtime data from db": http://localhost:8080/admin/tournament?admin=true 
   - DELETE ALL CALCULATIONS
   - DELETE ALL POINTS
   - DANGER DELETE TOURNAMENT QUEUE HISTORY

4. delete state on tablets: http://localhost:8080/admin/tournament-queue?admin=true
   - Zeige Reset Screen
   - -> auf allen Tablets "RESET" drücken


**after the tournament**

1. copy the RawData backup data -> follow: backup RawPoints




# import process


## import master data

> NOTE: master data can be updated on an existing database, see "update master data" below.
> The steps here set up a database from scratch.

0. DROP the whole schema (all data will be deleted!!!!): execute this script with the db tool e.g. dbeaver: backend/src/lib/db/reset.db.test.sql

1. export the excel sheets to csv (example: https://docs.google.com/spreadsheets/d/1Ax-EIuKVjAHVa0QG8diFmNAYTSgnSU8DpqN1bcepXhg/edit?usp=sharing)
2. copy the csv files to the master-data folder: [backend/src/lib/db-migrations/master-data/](backend/src/lib/db-migrations/master-data/)
    - [backend/src/lib/db-migrations/master-data/Category.csv](backend/src/lib/db-migrations/master-data/Category.csv)
    - [backend/src/lib/db-migrations/master-data/Combination.csv](backend/src/lib/db-migrations/master-data/Combination.csv)
    - [backend/src/lib/db-migrations/master-data/Criteria.csv](backend/src/lib/db-migrations/master-data/Criteria.csv)
    - [backend/src/lib/db-migrations/master-data/JudgingRule.csv](backend/src/lib/db-migrations/master-data/JudgingRule.csv)
3. update the reportDefinitions file: [./frontend/src/lib/reportDefinitions.ts](./frontend/src/lib/reportDefinitions.ts) 
4. if the reportsDefinitions have changed, run:

    ```sh
    cd backend
    npm run build
    cd ../frontend
    npm run build
    ```
5. generate the db schema/tables and data types:

    ```sh
    cd backend
    npm run generate
    ```



## rulesets and versions

The definitions (judging rules, criteria, categories, combinations) are one version of a **ruleset**. A tournament is
judged by the version it was created with; new tournaments get the current version. The csv files in `master-data`
are one version, named in `backend/.env`:

```sh
RULESET_NAME=Rope Skipping Swiss   # default: Regelwerk
RULESET_VERSION=2026               # default: 1
```

- An existing database gets its first ruleset with `npm run db:update`; all definitions and tournaments go into it.
- Changes within a version (a weight, a new category) are made in the csv files and loaded with `npm run db:update`
  as before. They apply to every tournament of that version.
- New rules for a new season are a new version, so that the tournaments of the old season can still be calculated
  with their rules:

    ```sh
    cd backend
    npm run ruleset:new-version -- 2027
    ```

    This copies the current version in the database into a new one with ids of its own and writes these ids into the
    csv files. Then set `RULESET_VERSION=2027` in `backend/.env`, restart the backend, change the csv files and run
    `npm run db:update`. `db:update` refuses csv files whose ids belong to another version than the one in `.env`.
- Name, version and organiser of a ruleset, and the ruleset of a tournament that has no performances yet, can be
  changed under `/admin/organisations`.
- Records follow their category through the versions by the name of the category.


## manage the ruleset

The definitions of a ruleset are managed under `/admin/ruleset` ("Regelwerk verwalten"), without the command line
and without a restart:

- **Read csv files:** choose one or more of `JudgingRule.csv`, `Category.csv`, `Criteria.csv`, `Combination.csv`
  (exported from the Excel file). They are recognised by their columns. A preview shows what is new and what
  changes, field by field, and what is wrong with the files. Nothing is changed until "Übernehmen"; then all files
  are applied or none.
- Rows are updated by their id and new rows are inserted, nothing is deleted. Rows that are stored but not in the
  files are listed and stay.
- The backend and the public displays work with the new definitions at once.
- **Export:** the stored definitions of the chosen version as csv files in the same format.

The changes apply to every tournament of that version of the ruleset. It is the same update as
`npm run db:update` below, which still works for setting up a computer.


### report definitions

Titles and names of categories, combinations and criteria, the order of the columns in the rankings, the order in
which the categories decide between equal combination ranks (`combinationPriority`) and the mixed categories
(`combinationMixed`) are the report definitions of a ruleset: one JSON file, under "Ranglisten-Definition" on
`/admin/ruleset`.

1. "Als JSON herunterladen" gives the definitions that are used (the ones of the program, as long as the ruleset
   has none of its own).
2. Change the file and read it with "JSON-Datei einlesen". A preview tells which entries are new, changed or
   removed and what is wrong with the file.
3. "Speichern" stores it for the ruleset. The calculation uses it at once, the pages after they are loaded again.
   No build.

`npm run ruleset:new-version` takes the stored report definitions along into the new version.


## update master data (command line)

Changes in the definitions (a new category or criteria, other weights, times, calculation building blocks) can be
brought into an existing database without dropping it:

1. export the excel sheets to csv and copy them to [backend/src/lib/db-migrations/master-data/](backend/src/lib/db-migrations/master-data/)
2. run

    ```sh
    cd backend
    npm run db:update
    ```

    Existing rows are updated by their id, new rows are inserted, nothing is deleted. Tournament data, raw points and
    results are not touched. A value that is not allowed stops the update and leaves the master data as it was.
3. restart the backend (it keeps categories and criteria in memory)

### calculation building blocks (Criteria.csv)

How points are calculated is part of the definition. The columns are optional; empty means "as always":

| column | values | empty |
| --- | --- | --- |
| `criteriaAggregation` | `average`: mean of the judges; `bandwidth`: counted disciplines, judges further apart than the tolerance are dropped | `bandwidth` for the criteria `speed` and `tripleUnders`, else `average` |
| `criteriaTolerance` | number, how far two judges may be apart (bandwidth) | 5 |
| `criteriaRounding` | `ceil`: rounded up to a whole number; `decimal1`: one decimal | `ceil` for `speed` and `tripleUnders`, else `decimal1` |
| `subCriteriaAggregation` (per sub criteria) | `sum`: added up; `max`: only the highest counts (best try) | `max` for sub criteria named `count…Try`, else `sum` |

A criteria with `bandwidth` is a counted discipline: the public display can show its live score.

### times and sound (Category.csv)

| column | meaning |
| --- | --- |
| `durationSeconds` | time between start and end signal (empty: no fixed time) |
| `sectionSeconds` | relays: time per skipper (4 x 30 s: 30) |
| `soundFile` | sound track of the discipline, path below the sounds folder |
| `soundStartSeconds` | position of the start beep in the sound file |

### ranking, unit and attributes (Category.csv)

These columns are optional; a csv file without them works as before.

| column | meaning | empty |
| --- | --- | --- |
| `rankingDirection` | `desc`: the higher result wins (points, counted jumps); `asc`: the lower result wins (times). It applies to the ranking of the category and to its records | `desc` |
| `resultUnit` | what a result is counted or measured in, e.g. `Sprünge`, `s`, `m` (stored, not shown anywhere yet) | points |
| `attributes` | free attributes of the category as a JSON object, e.g. `{"ageClass":"U16","gender":"f"}` | none |

The columns `competition`, `group`, `level`, `type` and `discipline` come from rope skipping and may be empty.

### sounds folder

The sound files are not part of the repository. They live on the competition computer below one folder,
`SOUNDS_DIR` in `backend/.env` (default `./sounds`, seen from the `backend` folder):

```
<SOUNDS_DIR>/02_Einzelwettkampf/30sec (SRSS) Single Rope Speed Sprint.mp3   <- Category.soundFile
<SOUNDS_DIR>/04_Teamwettkampf/…
<SOUNDS_DIR>/music/<tournamentId>/<performanceId>__<name>.mp3               <- music of the teams (uploaded)
<SOUNDS_DIR>/jingle/<name>.mp3                                              <- jingles of the event (optional)
<SOUNDS_DIR>/jingle/record__<name>.mp3                                      <- jingle of a new record (optional)
```

- The tournament queue dashboard plays the sound of the current slot on the computer it is opened on (the one
  connected to the sound system). A category with `soundFile` uses that track for all fields of the slot; with
  `soundStartSeconds` the run starts with the start beep (remaining time on the public displays, tempo curve from
  the beep). A missing file is shown on the dashboard. Without `soundStartSeconds` the track is just played
  (compulsory: `02_Einzelwettkampf/Compulsary_musik.wav` for all compulsory categories).
- Categories without `soundFile` (freestyle, show) play the music the team handed in. It is uploaded per
  performance under `/admin/music` or directly on the dashboard (mp3, wav, m4a, aac, ogg, flac; up to 80 MB).
- The jingle of a new record is a fanfare built into the dashboard. To use a sound file of your own, choose it
  under `/admin/music` ("Rekord-Jingle") or put it into the `jingle` folder as `record.mp3` (any sound format).
  A record is on the displays for 15 seconds; a longer file fades out after that.
- Jingles (walk-in, fanfare, anthem …) are the other sound files of the `jingle` folder: upload them under
  `/admin/music` ("Jingles") or put them there. They show up as buttons on the dashboard and the sound desk. Every
  other sound file of the sounds folder can be played there too, folded away by folder. One sound plays at a time;
  jingles are locked while a track or the music of a team is playing.
- The player shows what is playing with pause, position, fade out, stop and volume. A track with a start beep can
  only be stopped (its position is the time of the run).

### sound desk (second notebook)

By default the computer of the tournament queue dashboard plays the sound. If another notebook is connected to the
sound system, open `/admin/sound` there and press "Ton-Pult einschalten". While a sound desk is switched on

- the music master can start everything on the sound desk itself (it follows the queue), and
- what is started on the tournament queue dashboard (track, music, jingles, record jingle) plays on the sound desk,
  not on the dashboard computer. The dashboard shows what is playing and can pause, seek and stop it; the volume is
  set on the sound desk. "Hier abspielen" on the dashboard plays on the dashboard computer anyway.

Keep the sound desk window open and in front (a browser slows down pages in the background). Without a connection
to the server the sound desk keeps playing what was started on it, but does not follow the queue or the dashboard.
- Keep the `music` and `jingle` folders when moving to another computer; they are not in the database backup.


## import the record list

The records a new result is compared with (e.g. the Swiss records) are a csv file of the organiser, in the format of
[backend/src/lib/db-migrations/master-data/CompetitionRecord.example.csv](backend/src/lib/db-migrations/master-data/CompetitionRecord.example.csv).

1. name the file in [backend/.env](backend/.env), seen from the `backend` folder:

    ```sh
    RECORDS_FILE=../../competition-ropeskipping-swiss/records/CompetitionRecord.csv
    ```
2. run `npm run db:records` (or `npm run db:update`, which does it as its last step)

Rows are updated by their id; records that were confirmed during a tournament stay. Without `RECORDS_FILE` no
records are loaded and the ones in the database are left as they are.

Records are kept in **record lists**. The records of `RECORDS_FILE` go into the list named in `backend/.env`:

```sh
RECORD_LIST_NAME=Schweizer Rekorde   # name of the list (default: Rekorde)
RECORD_LABEL=Schweizer Rekord        # how one record is called: "Neuer Schweizer Rekord" (default: Rekord)
```

Records that have no list yet (a database from before there were lists) are put into that list by
`npm run db:update`. Name, label and the organisation a list belongs to can also be changed under `/admin/records`.
The lists of the organiser of a tournament apply to it, and the lists that belong to nobody; a tournament without
an organiser is compared with every list.


## organisations, organiser and host

Clubs, federations and other organisers are organisations (table `Organisation`, the former `Club`;
`npm run db:update` renames it). Under `/admin/organisations` you add a federation or another organiser and set the
organiser and the host of each tournament. Clubs are still created with the tournament plan.


## event package

Everything that belongs to one competition as one zip file, under `/admin/plan` ("Wettkampf-Paket"):

```
package.json                     what the package is and holds
ruleset/JudgingRule.csv …        the definitions of the version of the ruleset the tournament is judged by
ruleset/reportDefinitions.json   names, titles and orders of the rankings
plan/Tournament.csv              the plan
records/<list>.csv               the record lists that apply, with the records set in the tournament
displays.json                    the public displays and what they show per judging rule
results/raw-points.json          what the judges entered
results/category-ranks.json|csv  the rankings per category
results/combination-ranks.json   the overall rankings
sound/…                          tracks, music of the teams, jingles ("Mit Ton exportieren")
```

- **After the competition** it is the archive of the event: keep it in the data folder of the organiser. The
  record list in it holds the records that were confirmed in the tournament.
- **Before the competition** it is what goes to the organiser for checking, and what moves to another computer.
- The files in it have the formats that the pages read: the plan under `/admin/plan`, the definitions and the
  report definitions under `/admin/ruleset`.
- A package holds names of persons. It does not belong into a public repository.

Reading a whole package in one step is not built yet; its parts are read one by one on the pages above.


## manage the tournament plan

The plan of a tournament is managed under `/admin/plan` ("Turnier Plan verwalten"), no script and no Postman:

- **Read a plan file (csv):** export the plan sheet of the Excel file as csv and choose it. A preview shows what is
  new, what changes and what is removed, and what is wrong with the file (a category the ruleset of the tournament
  does not have, two performances on the same field in the same slot, the plan of another tournament …). Nothing
  is changed until "Übernehmen"; then everything is applied or nothing.
- **"Starts entfernen, die in der Datei fehlen":** on by default, the file is the whole plan. Switch it off to
  read a file that only holds a part.
- **Single performances:** add one, move it to another slot or field, replace the athlete or team, change the
  club, the category or the judges, remove it.
- **Judged performances are protected:** removing one, or giving it another category, deletes its judgements and
  has to be confirmed; its name cannot be changed any more. Moving it or changing its judges keeps the judgements.
  A performance that holds a confirmed record cannot be removed.
- **Export:** "Als csv exportieren" gives the stored plan in the format of a plan file (opens in Excel).

The tournament itself is created under `/admin/add-tournament` (or with the first import by script, below). The
csv file of a real competition holds names of persons: keep it in the data folder of the organiser.
A performance is told by its `performanceName`: a new name in the file is a new performance and the old one is
removed. Slots that are left without a performance stay in the queue.


## import tournament data (by script)

> NOTE: tournament updates should be possible before the event without having to DROP the whole DB Schema


1. export the excel sheets to csv (example: https://docs.google.com/spreadsheets/d/1Ax-EIuKVjAHVa0QG8diFmNAYTSgnSU8DpqN1bcepXhg/edit?usp=sharing)
2. copy the Tournament.csv file to the data folder of the organiser (see "data of the organiser"), not into this repository:
    - e.g. `../competition-ropeskipping-swiss/events/2026-team-sm/Tournament_TeamSM26.csv`
3. to transform to json, run the script (paths seen from the `backend` folder):

    ```sh
    cd backend
    npm run import:tournament -- ../../competition-ropeskipping-swiss/events/2026-team-sm/Tournament_TeamSM26.csv ../../competition-ropeskipping-swiss/events/2026-team-sm/Tournament_TeamSM26.json
    ```
4. upload the Tournament:

Note: the application must be running!

    ```sh
    # import Tournament.json data via postman test (-> POST body)
    # POST http://192.168.77.21:8080/api/tournaments/plan
    ```
5. upload other Tournament data e.g. for testing (repeat the previous step with other Tournament.json data)



## backup RawPoints

- the RawPoints at runtime are additionally automatically stored in json files (one for each RawPoint) in order to have a backup, if something would happen to the db. with the master-data and the RawPoints, all the Results can be recalculated.

Folder: [backend/backup](backend/backup)

1. zip the whole folder and rename it with the tournament name
2. copy the zip to a save location: e.g. https://drive.google.com/drive/folders/18_wugSlgD5wqF2gDvbTvUJ38ssNYPc9d




## restore RawPoints

> Precondition: master-data and tournament must be loaded.
> if the db is fresh, follow:
> - import master data
> - import tournament data

run this script:

```sh
cd backend
npm run restore
```