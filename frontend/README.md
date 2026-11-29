# Competition Frontend

built with the main frameworks: react & MUI

# Build & Run

copy .env.localhost or .env.setup to .env

```
cp .env.setup .env
```

## Development

- in development mode, auto refresh of pages on changes and source-maps are enabled.
- backend api calls are forwarded to the backend via proxy configuration [vite.config.ts](./vite.config.ts)

run:

```
cp .env.localhost .env
npm run dev
```

- it starts the vite application at the port 8081
- `server` -> http://localhost:8081

## Production

run:

```sh
cp .env.setup .env
npm run build
```

- it builds the single page application (dist folder)
- it will be served by the backend, therefore no need to start the frontend separately for production
- `server` -> started via backend: http://localhost:8080

# Pages

**Admin Section Overview** 

<server>/admin/overview

e.g. http://


**Judging Section**

<server>/admin/select-raw-point

or :

http://localhost:8080/judging/start?tournamentName=Team%20SM%202022&id=J1

**Tournament Admin**

<server>/admin/tournament?admin=true


**Live display for the audience (beamer)**

Set up which display shows which fields: <server>/admin/live-displays

- <server>/display/1, <server>/display/2, … one address per display (beamer computer)
- <server>/display shows all fields of the current slot

The display follows the tournament queue by itself. For speed disciplines it shows the combined score live,
the tempo and the comparison with the best of the slot; nothing about single judges.

Raspberry Pi in kiosk mode, e.g.:

```sh
chromium-browser --kiosk --noerrdialogs --disable-infobars http://192.168.77.21:8080/display/1
```
