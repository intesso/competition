/* eslint-disable camelcase */
// Creates the CompetitionRecord table (if missing) and loads the Swiss records from
// src/lib/db-migrations/master-data/CompetitionRecord.csv. Safe to run again: master rows are updated by id,
// records confirmed during a tournament (with performanceId) are left alone.
//
//   npm run db:records
//
// Not a pg-migrations migration on purpose: pg-migrations needs an exported function in .ts migrations,
// 0002-insert-master-data.ts has none, so `generate:dbddl` stops there on an existing database.
import '../../../dotenv'
import { readCsvFile } from '../db/csv-import'
import { Category, db, sql } from '../db/database'

export async function applyCompetitionRecords () {
  await db.query(sql.file('./src/lib/db-migrations/0004-competition-record.sql'))

  const rows = await readCsvFile('./src/lib/db-migrations/master-data/CompetitionRecord.csv')
  rows.shift() // remove header
  const categories = await Category(db).find().all()
  const categoryIdByName = Object.fromEntries(categories.map(c => [c.categoryName, c.id]))

  for (const row of rows) {
    const categoryId = categoryIdByName[row[1]]
    if (!categoryId) throw new Error(`CompetitionRecord.csv: unknown categoryName ${row[1]}`)
    const now = new Date()
    await db.query(sql`
      INSERT INTO "CompetitionRecord" (
        id, "categoryId", "recordName", "recordGroup", "recordCondition", "recordValue", "recordUnit",
        "teamName", "clubName", "athletes", "eventName", "createdAt"
      ) VALUES (
        ${row[0]}, ${categoryId}, ${row[2]}, ${row[3]}, ${row[4] || null}, ${parseFloat(row[5])}, ${row[6]},
        ${row[7] || null}, ${row[8] || null}, ${row[9] || null}, ${row[10]}, ${now}
      )
      ON CONFLICT (id) DO UPDATE SET
        "categoryId" = EXCLUDED."categoryId", "recordName" = EXCLUDED."recordName", "recordGroup" = EXCLUDED."recordGroup",
        "recordCondition" = EXCLUDED."recordCondition", "recordValue" = EXCLUDED."recordValue", "recordUnit" = EXCLUDED."recordUnit",
        "teamName" = EXCLUDED."teamName", "clubName" = EXCLUDED."clubName", "athletes" = EXCLUDED."athletes",
        "eventName" = EXCLUDED."eventName", "updatedAt" = ${now}
    `)
  }
  console.log(`CompetitionRecord: ${rows.length} records loaded`)
}

if (require.main === module) {
  applyCompetitionRecords()
    .catch((err) => { console.error(err); process.exitCode = 1 })
    .finally(() => db.dispose())
}
