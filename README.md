# Competition

> The Competition System can be used to manage sports tournament with sophisticated judging criterias like e.g. rope skipping, gymnastics, roller skating, different sort of freestyle performances etc.

## which problems does it solve

- fully digitalized tournament judgement
- plan tournament
- execute tournament
- judge performers/performances
- create points/ranks reports
- generate UI based on predefined criteria
- automated tests to verify correctness of results


## what is in this repository

| Folder | What |
| --- | --- |
| `backend`, `frontend` | the scoring system for the hall: judge devices, queue, calculation, rankings, displays, sound |
| `portal` | the online portal: clubs register their athletes, teams, judges and music for a competition ([portal/README.md](./portal/README.md)) |
| `shared` | what both use: the format of a registration and its rules |
| `examples` | an example event with invented data |

Every project installs and runs on its own (`npm install` in its folder); the `package.json` here only has scripts
that run them from one place.


## try it

With Docker, in this folder:

```sh
cp .env.example .env
docker compose up -d --build
```

Then open http://localhost:8080/admin/overview and read the example event under "Wettkampf-Paket einlesen"
(see "run in a container" in the [data management](./DATA_MANAGEMENT.md)).


## further documentation links

- [requirements (DE)](./REQUIREMENTS.md)
- [architecture](./ARCHITECTURE.md)
- [technology](./TECHNOLOGY.md)
- [backend](./backend/README.md)
- [frontend](./frontend/README.md)
- [data management (input data)](./DATA_MANAGEMENT.md)
- [portal for the clubs](./portal/README.md)
- [example event](./examples/example-cup): a small competition with invented rules, clubs and persons as an event package, to try the system with (see "event package" in the data management)


## impressions

Here are some impressions

| Description | Impression |
| --- | --- |
| Calculation Engine | ![intesso](./docs/images/impressions/calculation-engine.png) |
| Administration Overview | ![intesso](./docs/images/impressions/admin-overview.png) |
| Choose Judgement Criteria | ![intesso](./docs/images/impressions/choose-criteria-judgement.png) |
| Tournament Dashboard | ![intesso](./docs/images/impressions/tournament-dashboard.png) |
| Administration Calculation | ![intesso](./docs/images/impressions/admin-calculation.png) |
| Category Ranks | ![intesso](./docs/images/impressions/category-ranks.png) |
| Combination Ranks | ![intesso](./docs/images/impressions/combination-ranks.png) |
| App: Judge Criteria Speed | ![intesso](./docs/images/impressions/judge-criteria-speed.jpg) |
| App: Judge Criteria Creativity | ![intesso](./docs/images/impressions/judge-criteria-creativity.jpg) |
| App: Judge Criteria Presentation | ![intesso](./docs/images/impressions/judge-criteria-presentation.jpg) |


## license

[MIT](LICENSE.md)

## contact

If this system is helpful for you or if you have any Questions / Requests, please let us know: andi.neck@intesso.com


## sponsor

this project is sponsored by: [intesso](http://intesso.com)

<img src="./docs/images/intesso_logo.jpg" width="400">