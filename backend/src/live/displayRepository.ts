import { resolve } from 'path'
import { v4 as uuidv4 } from 'uuid'
import { db, sql } from '../lib/db/database'
import { LiveDisplayConfig } from './interfaces'

// The table is created on first use: existing databases get it without a manual step
// (pg-migrations cannot apply new migrations on them, see src/lib/db-tools/competition-records.ts).
let ready: Promise<unknown> | null = null
function ensureTable () {
  if (!ready) {
    ready = db.query(sql.file(resolve(__dirname, '../lib/db-migrations/0005-live-display.sql')))
    ready.catch(() => { ready = null })
  }
  return ready
}

export async function findLiveDisplays (tournamentId: string): Promise<LiveDisplayConfig[]> {
  await ensureTable()
  const rows = await db.query(sql`
    SELECT "displayKey", "displayName", "locations"
    FROM "LiveDisplay"
    WHERE "tournamentId" = ${tournamentId}
    ORDER BY "displayKey" ASC
  `)
  return rows.map(r => ({
    displayKey: r.displayKey,
    displayName: r.displayName,
    locations: Array.isArray(r.locations) ? r.locations : []
  }))
}

// replaces all displays of the tournament
export async function replaceLiveDisplays (tournamentId: string, displays: LiveDisplayConfig[]) {
  await ensureTable()
  await db.tx(async (tx) => {
    await tx.query(sql`DELETE FROM "LiveDisplay" WHERE "tournamentId" = ${tournamentId}`)
    for (const d of displays) {
      await tx.query(sql`
        INSERT INTO "LiveDisplay" (id, "tournamentId", "displayKey", "displayName", "locations", "createdAt")
        VALUES (${uuidv4()}, ${tournamentId}, ${d.displayKey}, ${d.displayName}, ${JSON.stringify(d.locations)}::jsonb, ${new Date()})
      `)
    }
  })
  return await findLiveDisplays(tournamentId)
}
