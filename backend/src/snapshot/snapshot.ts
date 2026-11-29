// A snapshot is the whole database of the scoring computer as one zip file: every table as the JSON that
// PostgreSQL writes and reads itself, so numbers and times are not converted on the way (one thing changes: a JSON
// null in a jsonb column comes back as an empty column, which the program reads the same). It is what a spare
// computer needs to take over in the middle of a competition: plan, queue, raw points, results, records, displays.
// Sound files are not in it (they do not change during a competition and are copied once).
//
//   snapshot.json          what the snapshot is and holds
//   tables/<Table>.json    the rows of one table
//
// Restoring replaces every table in one transaction: completely or not at all. Both computers need the same
// tables and columns, which is the same version of the program.
import { IsolationLevel, Queryable } from '@databases/pg'
import { db, sql } from '../lib/db/database'
import { createZip, readZip } from '../lib/zip'

export const SNAPSHOT_FORMAT = 'competition-snapshot'
export const SNAPSHOT_FORMAT_VERSION = 1

export interface SnapshotTable {
  name: string
  columns: string[]
  rows: number
}

export interface SnapshotManifest {
  format: typeof SNAPSHOT_FORMAT
  formatVersion: number
  createdAt: string
  // why it was made: "slot 12 · Example Cup 2027" (the queue moved to that slot), "manual", "download"
  reason: string
  // the computer it was made on
  source: string
  tables: SnapshotTable[]
  // where every tournament stands, to tell snapshots apart without reading them
  tournaments: { tournamentName: string, slotNumber: number | null, rawPoints: number }[]
}

// what the last snapshot that replaced this database was (table "SnapshotState", not part of a snapshot)
export interface SnapshotState {
  restoredAt: string
  snapshotCreatedAt: string
  reason: string
  source: string
  fingerprint: string
}

// tables that belong to this computer and not to the data: the bookkeeping of the migration tool and of the snapshots
const isOwnTable = (name: string) => name.startsWith('atdatabases_') || name === 'SnapshotState'

// The tables in an order in which they can be filled: a table after the tables it refers to.
export function orderByReferences (tables: string[], references: { child: string, parent: string }[]): string[] {
  const known = new Set(tables)
  const parents = new Map<string, Set<string>>(tables.map(t => [t, new Set<string>()]))
  for (const { child, parent } of references) {
    // a table that refers to itself is filled in one statement, which PostgreSQL checks at its end
    if (child !== parent && known.has(child) && known.has(parent)) parents.get(child)?.add(parent)
  }
  const ordered: string[] = []
  const placed = new Set<string>()
  const remaining = [...tables].sort()
  while (remaining.length) {
    const next = remaining.findIndex(t => [...(parents.get(t) ?? [])].every(p => placed.has(p)))
    if (next < 0) throw new Error(`the tables refer to each other in a circle: ${remaining.join(', ')}`)
    const [table] = remaining.splice(next, 1)
    ordered.push(table)
    placed.add(table)
  }
  return ordered
}

// What differs between the tables of a snapshot and the tables of this database; empty: they fit.
export function compareTables (snapshot: { name: string, columns: string[] }[], database: { name: string, columns: string[] }[]): string[] {
  const differences: string[] = []
  const inDatabase = new Map(database.map(t => [t.name, t]))
  const inSnapshot = new Map(snapshot.map(t => [t.name, t]))
  for (const table of snapshot) {
    const own = inDatabase.get(table.name)
    if (!own) {
      differences.push(`the table "${table.name}" is in the snapshot and not in this database`)
      continue
    }
    const missing = table.columns.filter(c => !own.columns.includes(c))
    const extra = own.columns.filter(c => !table.columns.includes(c))
    if (missing.length) differences.push(`"${table.name}": ${missing.join(', ')} in the snapshot and not in this database`)
    if (extra.length) differences.push(`"${table.name}": ${extra.join(', ')} in this database and not in the snapshot`)
  }
  for (const table of database) {
    if (!inSnapshot.has(table.name)) differences.push(`the table "${table.name}" is in this database and not in the snapshot`)
  }
  return differences
}

async function describeTables (q: Queryable): Promise<{ name: string, columns: string[] }[]> {
  const columns = (await q.query(sql`
    SELECT c.table_name AS "name", c.column_name AS "column"
    FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.is_generated = 'NEVER'
    ORDER BY c.table_name, c.ordinal_position`)) as { name: string, column: string }[]
  const references = (await q.query(sql`
    SELECT c.relname AS "child", p.relname AS "parent"
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_class p ON p.oid = k.confrelid
    JOIN pg_namespace n ON n.oid = k.connamespace
    WHERE k.contype = 'f' AND n.nspname = 'public'`)) as { child: string, parent: string }[]
  const byName = new Map<string, string[]>()
  for (const { name, column } of columns) {
    if (isOwnTable(name)) continue
    byName.set(name, [...(byName.get(name) ?? []), column])
  }
  return orderByReferences([...byName.keys()], references).map(name => ({ name, columns: byName.get(name) ?? [] }))
}

// One value for the content of all tables: the same as long as no row was added, changed or removed.
async function fingerprint (q: Queryable, tables: { name: string }[]): Promise<string> {
  const hashes: string[] = []
  for (const table of tables) {
    const [{ hash }] = await q.query(sql`SELECT md5(coalesce(string_agg(h, '' ORDER BY h), '')) AS "hash" FROM (SELECT md5(t::text) AS h FROM ${sql.ident(table.name)} t) AS hashes`)
    hashes.push(`${table.name}:${hash}`)
  }
  const [{ hash }] = await q.query(sql`SELECT md5(${hashes.join('|')}) AS "hash"`)
  return hash
}

let stateTable: Promise<unknown> | null = null
function ensureStateTable () {
  if (!stateTable) {
    stateTable = db.query(sql`
      CREATE TABLE IF NOT EXISTS "SnapshotState" (
        id integer NOT NULL DEFAULT 1,
        "restoredAt" timestamptz NOT NULL,
        "snapshotCreatedAt" timestamptz NOT NULL,
        "reason" text NOT NULL,
        "source" text NOT NULL,
        "fingerprint" text NOT NULL,
        CONSTRAINT "SnapshotStatePK" PRIMARY KEY (id),
        CONSTRAINT "SnapshotStateOneRow" CHECK (id = 1)
      )`)
    stateTable.catch(() => { stateTable = null })
  }
  return stateTable
}

export async function createSnapshot (reason: string, source: string): Promise<{ zip: Buffer, manifest: SnapshotManifest }> {
  // one point in time for all tables, while the judges go on entering
  return await db.tx(async (tx) => {
    const tables: SnapshotTable[] = []
    const files: { name: string, data: string }[] = []
    for (const table of await describeTables(tx)) {
      // as text: the numbers and times stay as PostgreSQL wrote them
      const [{ rows, count }] = await tx.query(sql`SELECT coalesce(json_agg(t), '[]'::json)::text AS "rows", count(*)::int AS "count" FROM ${sql.ident(table.name)} t`)
      tables.push({ ...table, rows: count })
      files.push({ name: `tables/${table.name}.json`, data: rows })
    }
    const tournaments = (await tx.query(sql`
      SELECT t."tournamentName", q."slotNumber",
        (SELECT count(*)::int FROM "RawPoint" r JOIN "Performance" p ON p.id = r."performanceId" WHERE p."tournamentId" = t.id) AS "rawPoints"
      FROM "Tournament" t LEFT JOIN "TournamentQueue" q ON q."tournamentId" = t.id
      ORDER BY t."tournamentName"`)) as SnapshotManifest['tournaments']
    const manifest: SnapshotManifest = { format: SNAPSHOT_FORMAT, formatVersion: SNAPSHOT_FORMAT_VERSION, createdAt: new Date().toISOString(), reason, source, tables, tournaments }
    return { zip: createZip([{ name: 'snapshot.json', data: JSON.stringify(manifest, null, 2) }, ...files]), manifest }
  }, { isolationLevel: IsolationLevel.REPEATABLE_READ, readOnly: true })
}

export function readSnapshotManifest (entries: { name: string, data: Buffer }[]): SnapshotManifest {
  const file = entries.find(e => e.name === 'snapshot.json')
  if (!file) throw new Error('not a snapshot: snapshot.json is missing (an event package is read under /admin/package)')
  let manifest: SnapshotManifest
  try {
    manifest = JSON.parse(file.data.toString('utf8'))
  } catch (error) {
    throw new Error('not a snapshot: snapshot.json is not JSON')
  }
  if (manifest?.format !== SNAPSHOT_FORMAT || !Array.isArray(manifest.tables)) throw new Error('not a snapshot: snapshot.json is not the one of a snapshot')
  if (manifest.formatVersion !== SNAPSHOT_FORMAT_VERSION) throw new Error(`the snapshot has format version ${manifest.formatVersion}, this program reads version ${SNAPSHOT_FORMAT_VERSION}`)
  return manifest
}

export async function findSnapshotState (): Promise<SnapshotState | null> {
  await ensureStateTable()
  const [row] = await db.query(sql`SELECT "restoredAt", "snapshotCreatedAt", "reason", "source", "fingerprint" FROM "SnapshotState" WHERE id = 1`)
  if (!row) return null
  return { ...row, restoredAt: new Date(row.restoredAt).toISOString(), snapshotCreatedAt: new Date(row.snapshotCreatedAt).toISOString() }
}

// true: rows were added, changed or removed here since the last snapshot replaced this database
export async function changedSinceRestore (state: SnapshotState): Promise<boolean> {
  return (await db.tx(async tx => await fingerprint(tx, await describeTables(tx)), { isolationLevel: IsolationLevel.REPEATABLE_READ, readOnly: true })) !== state.fingerprint
}

export class SnapshotRefused extends Error {}

// Replaces the content of every table by the one of the snapshot.
// force false: refused when this database was changed since the last snapshot replaced it, so that a computer
// that has taken over is not set back by the computer it took over from.
export async function restoreSnapshot (zip: Buffer, force: boolean): Promise<SnapshotManifest> {
  const entries = readZip(zip)
  const manifest = readSnapshotManifest(entries)
  await ensureStateTable()
  await db.tx(async (tx) => {
    const tables = await describeTables(tx)
    const differences = compareTables(manifest.tables, tables)
    if (differences.length) {
      throw new Error(`the snapshot does not fit this database, both computers need the same version of the program (and \`npm run db:update\`): ${differences.slice(0, 5).join('; ')}`)
    }
    if (!force) {
      const [state] = await tx.query(sql`SELECT "fingerprint" FROM "SnapshotState" WHERE id = 1`)
      if (state && state.fingerprint !== await fingerprint(tx, tables)) {
        throw new SnapshotRefused('this computer was changed since the last snapshot it took over: it is in use and keeps its data')
      }
    }
    await tx.query(sql`TRUNCATE ${sql.join(tables.map(t => sql.ident(t.name)), sql`, `)}`)
    for (const table of tables) {
      const file = entries.find(e => e.name === `tables/${table.name}.json`)
      if (!file) throw new Error(`the snapshot is damaged: tables/${table.name}.json is missing`)
      const columns = sql.join(table.columns.map(c => sql.ident(c)), sql`, `)
      await tx.query(sql`INSERT INTO ${sql.ident(table.name)} (${columns}) SELECT ${columns} FROM json_populate_recordset(null::${sql.ident(table.name)}, ${file.data.toString('utf8')}::json)`)
      const [{ count }] = await tx.query(sql`SELECT count(*)::int AS "count" FROM ${sql.ident(table.name)}`)
      const expected = manifest.tables.find(t => t.name === table.name)?.rows
      if (count !== expected) throw new Error(`the snapshot is damaged: "${table.name}" has ${count} rows instead of ${expected}`)
    }
    await tx.query(sql`
      INSERT INTO "SnapshotState" (id, "restoredAt", "snapshotCreatedAt", "reason", "source", "fingerprint")
      VALUES (1, now(), ${manifest.createdAt}, ${manifest.reason ?? ''}, ${manifest.source ?? ''}, ${await fingerprint(tx, tables)})
      ON CONFLICT (id) DO UPDATE SET "restoredAt" = EXCLUDED."restoredAt", "snapshotCreatedAt" = EXCLUDED."snapshotCreatedAt",
        "reason" = EXCLUDED."reason", "source" = EXCLUDED."source", "fingerprint" = EXCLUDED."fingerprint"`)
  })
  return manifest
}
