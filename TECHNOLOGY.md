# Technology

- language: Typescript/Javascript

## Frontend

- Tested Devices: Android: Galaxy Tab A7 Lite (should work on any device)
- WebFrontend Framework: React, MUI
- Kiosk App to keep the App always in front and lock other interactions: Fully Kiosk Browser Lockdown | Android Kiosk Mode App 

## API

- API documentation: https://swagger.io/specification/
  (not up to date)

## Backend

- node.js
- Rest API / Web: koa
- swagger API validation (not up to date)
- CalculationRule Engine to calculate points/ranks: in-process TypeScript (`backend/src/calculation/engine.ts`), formerly Node-RED


## Running

- on site: Docker with two containers, the program (Node 26) and PostgreSQL 17 (`docker-compose.yml`); or Node, pm2 and PostgreSQL installed by hand
- snapshots of the database for the backup folder and the spare computer: zip files written by the program itself, no `pg_dump` needed


## Reporting: 

- https://jsreport.net/

(currently not yet in use)
(currently html tables are generated -> copy&paste into excel)