// The tables of the database, without the generated description of them (src/lib/db/__generated__): this is
// what creates the tables that description is generated from.
import { Queryable, sql } from '@databases/pg'
import { resolve } from 'path'

export const migrations = resolve(__dirname, '../db-migrations')

// the tables of an empty database
export const INITIAL_SQL = '0001-initial-setup.sql'

// what was added after the initial setup; every file can be applied again
export const IDEMPOTENT_SQL = ['0004-competition-record.sql', '0005-live-display.sql', '0006-live-screen.sql', '0007-calculation-rules-and-times.sql', '0008-organisations-and-record-lists.sql', '0009-ruleset.sql', '0010-general-category.sql', '0011-report-definition.sql', '0012-current-ruleset.sql', '0013-registration.sql']

export async function applySchemaUpdates (q: Queryable) {
  for (const file of IDEMPOTENT_SQL) {
    await q.query(sql.file(resolve(migrations, file)))
  }
}
