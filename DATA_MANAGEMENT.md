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
- after every slot the whole database is written to a file (a snapshot) and sent to the spare computer, see "snapshots" and "spare computer" at the end.




# what to do when

**planning the tournament**

1. if master data has changed (change in categories etc.) -> follow: import master data
2. upload the new tournament -> follow: import tournament data


**just before the tournament**

1. update the current tournament: [backend/.env](backend/.env), in a container the file `.env` next to
   `docker-compose.yml` (then `docker compose up -d`)

    ```sh
    # get `tournamentName`s
    curl --location 'http://<scoring computer>:8080/api/tournaments' 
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

5. set up the spare computer and check that it takes a snapshot over -> follow: spare computer


**after the tournament**

1. copy the RawData backup data -> follow: backup RawPoints
2. export the event package under `/admin/plan` ("Wettkampf-Paket") and keep it with the data of the organiser: it
   is the archive of the event -> follow: event package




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
- One ruleset is the **current** one: new tournaments (plan import by script, new tournament in the administration)
  are judged by it. `npm run ruleset:new-version` makes the new version the current one; a ruleset that comes with
  an event package only becomes the current one in a database that has none. "Als aktuell setzen" under
  `/admin/organisations` changes it.
- Records follow their category through the versions by the name of the category.


## manage the ruleset

The definitions of a ruleset are managed under `/admin/ruleset` ("Regelwerk verwalten"), without the command line
and without a restart:

- **Read csv files:** choose one or more of `JudgingRule.csv`, `Category.csv`, `Criteria.csv`, `Combination.csv`
  (exported from the Excel file). They are recognised by their columns. A preview shows what is new and what
  changes, field by field, and what is wrong with the files. Nothing is changed until "Übernehmen"; then all files
  are applied or none. A cell that has to be a number and is none (a weight "1,5" or "high") is an error.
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


### tests per category

What the judges enter and what has to come out, as data: the acceptance of a ruleset before a competition. Under
"Tests pro Kategorie" on `/admin/ruleset`:

1. "Vorlage herunterladen (csv)" gives a csv file with one test per category, one judge per criteria and every sub
   criteria at 0.
2. Fill it in with Excel: one row per value a judge enters. More judges are more rows with another `judgeId`,
   more tests of a category are rows with another name in `test`.

    ```
    test,categoryName,judgeId,criteriaName,subCriteriaName,value,expectedCategoryPoint,expectedCriteriaPoint
    U15 speed close together,single-u15-speed,J1,speed,count,100,101,101
    U15 speed close together,single-u15-speed,J2,speed,count,101,,
    U15 speed close together,single-u15-speed,J3,speed,count,102,,
    ```

    The expected numbers stand on any row of the test (`expectedCategoryPoint`) and of the criteria
    (`expectedCriteriaPoint`). A test without expected numbers only shows what comes out.
3. "Tests ausführen" reads the file, runs it through the calculation engine with the stored definitions of
   the ruleset and shows per test what was calculated and what differs. Nothing is stored and no result of a
   tournament is touched.

The same file as JSON is read too (see `backend/src/judging/rulesetTests.ts`). The tests of an organiser belong
into the folder `tests/` of the event package, where the import runs them (see below).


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

Everything that belongs to one competition as one zip file. It is exported under `/admin/plan`
("Wettkampf-Paket") and read under `/admin/package` ("Wettkampf-Paket einlesen").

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
tests/*.csv|json                 tests per category (not exported, written by the organiser)
```

Only the record lists of the organiser and the records of categories the ruleset of the tournament has are
exported.

- **After the competition** it is the archive of the event: keep it in the data folder of the organiser. The
  record list in it holds the records that were confirmed in the tournament.
- **Before the competition** it is what goes to the organiser for checking, and what moves to another computer.
- The files in it have the formats that the pages read: the plan under `/admin/plan`, the definitions and the
  report definitions under `/admin/ruleset`.
- A package holds names of persons. It does not belong into a public repository.

### reading a package

Under `/admin/package`: choose the zip file. The preview tells what the package would change: whether the ruleset
and the tournament exist, the definitions field by field, the plan (new, changed, removed performances), the
record lists, the displays and the outcome of the tests of the package. Nothing is changed until "Einlesen".

- Everything in the database is applied or nothing. A package with an error (a definition that does not fit, a
  number that is none, a plan row without category, a file that is not what it should be) is refused with the
  list of what is wrong.
- A ruleset that does not exist is created (name and version from `package.json`), with the organiser and the
  host. An existing one is updated by the ids of its rows, as on `/admin/ruleset`.
- A tournament that does not exist is created. An existing one gets the plan of the package: performances that are
  missing in the package are removed. If judgements would be lost with them, the import asks before it does so.
  A tournament that is judged by another ruleset than the one of the package is refused.
- Records are added and updated by their id. Records of categories the ruleset does not have are left out, with a
  warning.
- "Rohpunkte mitnehmen" takes `results/raw-points.json` along, only into a tournament that has no raw points yet
  (a spare computer, an archive that is looked at again). The results are then calculated from them; the result
  files of the package are not read.
- "Tondateien mitnehmen" writes the files of `sound/` into the sounds folder.
- Reading the same package again changes nothing.

### building a package from a folder

A package can be kept unzipped, as a folder with the files above (in the repository of the organiser, with the
tests in `tests/`):

```sh
cd backend
npm run package:zip -- <folder> [<zip file>]
```

### example event

`examples/example-cup` is such a folder: the "Example Cup 2027" with invented rules ("Example Rules": a counted
and a judged discipline, four categories), invented clubs and persons, a record list of its own ("Cup-Rekord"),
displays and eight tests. It shows an organiser what a package needs and is what to try the system with:

```sh
cd backend
npm run example:package     # writes examples/example-cup.competition.zip
```

Then read the zip file under `/admin/package`. The files of the folder are written by
`python3 examples/build-example.py`; change the definitions there, not the csv files.


## registrations of the clubs (portal)

The clubs register their teams, judges and music in the portal ([portal/README.md](portal/README.md)). The
organiser downloads them there ("Meldungen mit Musik (zip)") and reads them for a tournament under
`/admin/registration` ("Meldungen der Vereine"):

1. **Read the file.** A preview tells what it holds and which teams are new, changed or not registered any more.
   The file can be read again whenever the registrations change; what follows is kept.
2. **Say which category each part is.** A team starts once per part of its discipline (a show team: two speed
   relays and its show). Per discipline and age class the page asks for the category of the ruleset of each part.
   It suggests the category whose name fits; check the suggestions. A part without a category is not judged at
   this tournament.
3. **Start numbers.** Per group the first number (e.g. 401 for Show u12); "Fehlende Startnummern vergeben" numbers
   the teams, the clubs taking turns. A team keeps its number when the file is read again, and the number of a
   team that withdrew is not given away. Teams that are new get their number when the file is read.
4. **Slots and fields, as a suggestion.** The programme is a list of blocks, from top to bottom: a part without
   music (a speed relay) is one block for all its teams on every field, a part with music (the show of an age
   class, a freestyle) a block on one field. Set the names of the fields, the first slot and the start time,
   put the blocks into the order of the day, and per block how many fields are used at the same time and how
   many minutes a slot takes. "Vorschlag für alle Starts" shows the slots with their times and what it does to
   the plan; "In den Plan übernehmen" applies it. Within a block the starts go by discipline, age class and
   start number; two teams that share a person are never in the same slot. Judges are not assigned: they are
   added in the plan as before, and a start that moves keeps its judges.
   Once a start is judged the plan is not rearranged any more; "Nur die offenen Starts anhängen" then puts
   starts without a slot (late registrations) after the last slot.
5. **Starts and plan.** "Plan-Vorlage (csv)" is a plan file with every start and its start number: the ones that
   are planned with slot, field and judges, the others with these columns empty. Fill in slot and field (and
   judges) and read the file under `/admin/plan`. Rows without slot and field stay open and can be planned later.
   The page shows how many starts are planned, how many are open, and performances of the plan nobody is
   registered for.
6. **Judges, as a suggestion.** For the starts that are planned. Per block and criteria: how many judges a start
   gets, and which skill of the registered judges qualifies ("alle gemeldeten": any of them). Set the number of
   judge devices and how many slots before an own start a judge is left free. The fields of a slot share the
   devices in their order (three counters per field: J1 to J3 on the first field, J4 to J6 on the second; a show
   has every device), and the criteria go by their name, so a device judges the same criteria in every block.
   For the persons: who sat at a device in the slot before stays there; a judge who starts in this slot or in
   the next ones is left free; otherwise the judge who has judged least comes first, one of another club than
   the team before one of its own; a judge registered for half a day is used in at most half of the slots.
   "Vorschlag anzeigen" shows every slot with its devices and names, how often everybody is used, and the seats
   nobody could be found for; "In den Plan übernehmen" writes the judges into the plan. Slots and fields stay as
   they are, and starts that are judged keep their judges. It is a draft: correct single starts in the plan.
7. **Music.** The music of the zip file is kept in `<SOUNDS_DIR>/registration/<tournamentId>`. A start that gets
   planned gets the music of its team for that part by itself (as if it was uploaded under `/admin/music`); music
   that was uploaded there by hand is never replaced.

"Teilnehmende (csv)" and "Wertungsrichter:innen (csv)" are the lists the organiser kept in a spreadsheet.

The registration holds names and dates of birth. It is stored in the database of the scoring computer (table
`Registration`) and is part of a snapshot, not of an event package.


## manage the tournament plan

The plan of a tournament is managed under `/admin/plan` ("Turnier Plan verwalten"), no script and no Postman:

- **Read a plan file (csv):** export the plan sheet of the Excel file as csv and choose it. A preview shows what is
  new, what changes and what is removed, and what is wrong with the file (a category the ruleset of the tournament
  does not have, two performances on the same field in the same slot, the plan of another tournament …). Nothing
  is changed until "Übernehmen"; then everything is applied or nothing.
- **"Starts entfernen, die in der Datei fehlen":** on by default, the file is the whole plan. Switch it off to
  read a file that only holds a part.
- **Rows without slot and field** are starts that are not planned yet (the plan to fill in that comes from the
  registrations has them). They are no performance and no error: the preview counts them and leaves them out.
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
    # POST http://<scoring computer>:8080/api/tournaments/plan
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


# run the system

## run in a container

The program and its database run as containers on any notebook with Docker (Linux, Mac, Windows with Docker
Desktop). Nothing else is installed: no Node, no PostgreSQL.

```sh
cp .env.example .env            # the settings of this computer, see the comments in the file
docker compose up -d --build
```

- The administration is at `http://localhost:8080/admin/overview`; other devices reach the computer at
  `http://<its name or address>:8080`.
- The first start creates the tables in the empty database. It holds no ruleset and no tournament: read an event
  package under `/admin/package`, or a snapshot of another computer under `/admin/backup`. To try it with the
  example event:

    ```sh
    docker compose exec app npm run -s package:zip -- /app/examples/example-cup /data/example-cup.competition.zip
    ```

    The zip file is then in `./data` on the computer.
- **Data:** the database is in the Docker volume `competition_pgdata`. Snapshots, the json files of the raw points
  and the sound files are in the folder `./data` (`snapshots`, `backup`, `sounds`), next to `docker-compose.yml`.
- **Settings:** the file `.env` next to `docker-compose.yml` (`CURRENT_TOURNAMENT`, `COMPUTER_NAME`, `PORT`,
  `SPARE_SERVER`, `ACCEPT_SNAPSHOTS`, `DATA_DIR`). After a change: `docker compose up -d`.
- **Update of the program:** `git pull`, then `docker compose up -d --build`. Every start brings the tables up to
  date. Definitions come with packages; the csv files of `master-data` are not loaded in the container.
- The containers start again with Docker after a reboot. `docker compose logs -f app` shows what the program says,
  `docker compose down` stops it (the data stays).

**A computer without internet** gets the two images as one file:

```sh
# on a computer with internet, in the repository
docker compose build
docker save -o competition-images.tar competition:latest postgres:17-alpine
# on the other computer, with that file, docker-compose.yml and .env.example
docker load -i competition-images.tar
cp .env.example .env
docker compose up -d
```

An image runs on the kind of processor it was built on (Intel/AMD or ARM, e.g. a Mac with Apple silicon). For
another kind build it with `docker buildx build --platform linux/amd64 -t competition:latest .`.

The installation without a container (Node, pm2 and PostgreSQL as described in [backend/README.md](backend/README.md))
works as before. The settings named here are then in `backend/.env`.


## the address of the scoring computer

The pages talk to the computer they were loaded from. Judge devices, displays and the sound desk need one address:
`http://<scoring computer>:8080`.

- Give the scoring computer a fixed address in the router of the hall (so far 192.168.77.21), or a name if the
  router can do that. A spare computer takes over by getting that address or name; no device has to be changed.
- A frontend that is built by hand (`npm run build` in `frontend`) fixes the address when `frontend/.env` holds
  `SHARED_SERVER_ADDRESS`. Leave it out, as the container does.


## snapshots

A snapshot is the whole database as one zip file (`snapshot.json` and one file per table): plan, queue, raw
points, results, records and displays of all tournaments. It is what another computer needs to go on in the middle
of a competition.

It is made

- **after every slot**, when the queue moves, in the background;
- by hand under `/admin/backup` ("Jetzt sichern"), or as a download ("Sicherung herunterladen").

and goes

- into the snapshot folder (`SNAPSHOT_DIR`, in the container `./data/snapshots`); the last 50 are kept
  (`SNAPSHOT_KEEP`). Set `DATA_DIR` in `.env` to put the folder onto a second disk or a USB stick;
- to the spare computer (`SPARE_SERVER`), which replaces its database by it.

`/admin/backup` shows where snapshots go and how the last one went. The queue dashboard tells when the snapshot
after a slot could not be written or the spare computer did not take it.

Not in a snapshot: the sound files (they do not change during a competition) and the settings of the computer.

**Restoring by hand:** on a computer that was started with `ACCEPT_SNAPSHOTS=true`, under `/admin/backup`:
"Sicherungsdatei wählen und einspielen". All data of that computer is replaced, completely or not at all. Both
computers need the same version of the program; a snapshot whose tables differ from the ones of the computer is
refused. A computer without `ACCEPT_SNAPSHOTS=true` never lets its data be replaced.

Without a container the settings are in `backend/.env`: `SNAPSHOT_DIR=./backup/snapshots`, `SPARE_SERVER`,
`ACCEPT_SNAPSHOTS`.


## spare computer

A second notebook that is at the state of the last slot and takes over when the scoring computer fails.

**Before the competition**

1. Spare computer: the same version of the program, with `ACCEPT_SNAPSHOTS=true`, `COMPUTER_NAME=spare` and the
   same `CURRENT_TOURNAMENT` in `.env`. Start it: `docker compose up -d`.
2. Scoring computer: `SPARE_SERVER=http://<address of the spare computer>:8080` and `COMPUTER_NAME=main` in
   `.env`, then `docker compose up -d`.
3. Scoring computer, `/admin/backup`: "Jetzt sichern". The page tells that the spare computer took the snapshot
   over. The spare computer now holds everything; its `/admin/backup` shows which state.
4. Copy the folder `data/sounds` from the scoring computer to the spare computer.

**During the competition** there is nothing to do: after every slot the spare computer is at the state of the
scoring computer. Watch the queue dashboard for the message that it did not take a snapshot.

**When the scoring computer fails**

1. Switch the scoring computer off or take it off the network.
2. Give the spare computer its address (or name), so that the devices reach it at the address they know.
3. Open the queue dashboard on the spare computer. It stands at the slot of the last snapshot. Raw points that
   were sent in the running slot after that are missing: the dashboard shows which judges are open, they send
   again.
4. Go on. From the first change on (a raw point, the queue) the spare computer refuses snapshots of the scoring
   computer, so that the scoring computer cannot set it back when it comes up again. Do not use the scoring
   computer any more that day. `/admin/backup` on the scoring computer can overwrite the spare computer
   ("Ersatzrechner überschreiben"), with a confirmation, if that is ever wanted.

After the competition the spare computer holds the results: export the event package there.

**Rehearse it** before every competition with the test tournament: the steps above, a few slots with raw points,
then switch the scoring computer off and go on with the spare computer.
