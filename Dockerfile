# The competition system as one image: the backend, which also serves the built frontend.
# It needs a PostgreSQL database next to it, see docker-compose.yml and "run in a container" in DATA_MANAGEMENT.md.

# ---------- frontend: built once, served as files ----------
FROM node:26-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# no SHARED_SERVER_ADDRESS: the pages talk to the computer they were loaded from, whatever its name or address is
RUN npm run build

# ---------- backend ----------
FROM node:26-slim
ENV TZ=Europe/Zurich
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ ./
# the report definitions built into the program (what `npm run build` does)
COPY frontend/src/lib/reportDefinitions.ts ./build/reportDefinitions.ts
# what the scoring system shares with the portal
COPY shared/zip.ts shared/registration.ts ./build/
COPY --from=frontend /app/frontend/dist /app/frontend/dist
# the example event, to try the system with (/admin/package)
COPY examples/ /app/examples/

ENV PORT=8080 \
    BACKUP_RAW_DATA=/data/backup \
    SNAPSHOT_DIR=/data/snapshots \
    SOUNDS_DIR=/data/sounds
VOLUME /data
EXPOSE 8080
CMD ["sh", "docker-entrypoint.sh"]
