// Sets up the database of a computer that runs the program and does not develop it (the container, a spare
// computer): waits until the database answers, creates the tables in an empty database and brings an existing one
// up to date. It loads no definitions and no tournament: those come with an event package (/admin/package) or
// with a snapshot of another computer (/admin/backup).
//
//   npm run db:setup
//
// It does not need the generated description of the tables (`npm run generate:dbtypes`): that is generated after it.
// For development `npm run generate:dbddl` and `npm run db:update` set up a database with the csv files of
// master-data and the test tournaments.
import '../../../dotenv'
import createConnectionPool, { sql } from '@databases/pg'
import { resolve } from 'path'
import { applySchemaUpdates, INITIAL_SQL, migrations } from './schema'

const WAIT_SECONDS = 90

export async function setupDatabase () {
  const db = createConnectionPool({ connectionString: process.env.DB_CONNECTION, bigIntMode: 'bigint' })
  try {
    const until = Date.now() + WAIT_SECONDS * 1000
    for (;;) {
      try {
        await db.query(sql`SELECT 1`)
        break
      } catch (error) {
        if (Date.now() > until) throw new Error(`the database does not answer after ${WAIT_SECONDS} seconds: ${error instanceof Error ? error.message : error}`)
        console.log('waiting for the database …')
        await new Promise(resolve => setTimeout(resolve, 2000))
      }
    }
    const [{ exists }] = await db.query(sql`SELECT to_regclass('public."Tournament"') IS NOT NULL AS "exists"`)
    if (!exists) {
      console.log('empty database: creating the tables')
      await db.tx(async tx => await tx.query(sql.file(resolve(migrations, INITIAL_SQL))))
    }
    await applySchemaUpdates(db)
    console.log(exists ? 'database is up to date' : 'database is set up')
  } finally {
    await db.dispose()
  }
}

if (require.main === module) {
  setupDatabase().catch((err) => { console.error(err); process.exitCode = 1 })
}
