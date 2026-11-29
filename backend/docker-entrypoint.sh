#!/bin/sh
# Start of the container: database first, then the program.
set -e

# waits for the database, creates the tables in an empty one, brings an existing one up to date
npm run -s db:setup

# the description of the tables the program reads at its start
npx --no-install @databases/pg-schema-cli --database "$DB_CONNECTION" --directory src/lib/db/__generated__ > /dev/null

mkdir -p "$BACKUP_RAW_DATA" "$SNAPSHOT_DIR" "$SOUNDS_DIR"

# exec: the program gets the signals of the container and closes its database connections when it is stopped
exec node -r ts-node/register/transpile-only server.ts
