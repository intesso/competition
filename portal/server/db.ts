import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { config } from './config.ts'

// a date stays the text PostgreSQL has (yyyy-mm-dd): no time zone turns a birthday into the day before
pg.types.setTypeParser(1082, (value: string) => value)

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 })

export interface Queryable {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[], rowCount: number | null }>
}

export async function query<T = any> (text: string, params: unknown[] = [], q: Queryable = pool): Promise<T[]> {
  return (await q.query(text, params)).rows as T[]
}

// everything or nothing
export async function tx<T> (fn: (q: Queryable) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

// Waits for the database, creates the tables and makes the organisers of the settings accounts.
export async function setupDatabase (waitSeconds = 60) {
  const until = Date.now() + waitSeconds * 1000
  for (;;) {
    try {
      await pool.query('SELECT 1')
      break
    } catch (error) {
      if (Date.now() > until) throw new Error(`the database does not answer: ${error instanceof Error ? error.message : error}`)
      console.log('waiting for the database …')
      await new Promise(resolve => setTimeout(resolve, 2000))
    }
  }
  await pool.query(readFileSync(join(import.meta.dirname, 'schema.sql'), 'utf8'))
  for (const email of config.organisers) {
    await pool.query(
      'INSERT INTO "Account" (id, "email", "organiser") VALUES (gen_random_uuid(), $1, true) ON CONFLICT ("email") DO UPDATE SET "organiser" = true',
      [email]
    )
  }
}
