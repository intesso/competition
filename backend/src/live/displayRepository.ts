import { resolve } from 'path'
import { v4 as uuidv4 } from 'uuid'
import { db, sql } from '../lib/db/database'
import { LiveDisplayConfig } from './interfaces'

// The tables are created on first use: existing databases get them without a manual step
// (pg-migrations cannot apply new migrations on them, see src/lib/db-tools/competition-records.ts).
let ready: Promise<unknown> | null = null
function ensureTable () {
  if (!ready) {
    ready = (async () => {
      await db.query(sql.file(resolve(__dirname, '../lib/db-migrations/0005-live-display.sql')))
      await db.query(sql.file(resolve(__dirname, '../lib/db-migrations/0006-live-screen.sql')))
    })()
    ready.catch(() => { ready = null })
  }
  return ready
}

// judgingRuleId -> screen, only the rules that were set up
export async function findLiveScreens (tournamentId: string): Promise<{ [judgingRuleId: string]: string }> {
  await ensureTable()
  const rows = await db.query(sql`SELECT "judgingRuleId", "screen" FROM "LiveScreen" WHERE "tournamentId" = ${tournamentId}`)
  return Object.fromEntries(rows.map(r => [r.judgingRuleId, r.screen]))
}

export async function replaceLiveScreens (tournamentId: string, screens: { [judgingRuleId: string]: string }) {
  await ensureTable()
  await db.tx(async (tx) => {
    await tx.query(sql`DELETE FROM "LiveScreen" WHERE "tournamentId" = ${tournamentId}`)
    for (const [judgingRuleId, screen] of Object.entries(screens)) {
      await tx.query(sql`
        INSERT INTO "LiveScreen" (id, "tournamentId", "judgingRuleId", "screen", "createdAt")
        VALUES (${uuidv4()}, ${tournamentId}, ${judgingRuleId}, ${screen}, ${new Date()})
      `)
    }
  })
  return await findLiveScreens(tournamentId)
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
