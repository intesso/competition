/* eslint-disable camelcase */
// Creates the CompetitionRecord table (if missing) and loads the record list of the organiser from the csv file
// named in RECORDS_FILE (backend/.env; a path seen from the backend folder). Safe to run again: rows are updated
// by id, records confirmed during a tournament (with performanceId) are left alone.
// The records go into the record list named by RECORD_LIST_NAME (label RECORD_LABEL, see getDefaultRecordList).
// Without RECORDS_FILE no records are loaded: the list belongs to the organiser and is not part of this repository
// (format: src/lib/db-migrations/master-data/CompetitionRecord.example.csv, invented data).
//
//   npm run db:records
//
// Not a pg-migrations migration on purpose: pg-migrations needs an exported function in .ts migrations,
// 0002-insert-master-data.ts has none, so `generate:dbddl` stops there on an existing database.
import '../../../dotenv'
import { existsSync } from 'fs'
import { resolve } from 'path'
import { readCsvFile } from '../db/csv-import'
import { Category, db, sql } from '../db/database'
import { assignRecordsWithoutList, countRecordsWithoutList, getRecordListByName, insertRecordList, listRecordLists, updateRecordList } from '../../records/repository'

// The list the records of RECORDS_FILE belong to, and records that have no list yet (from before there were
// lists). Name and label come from backend/.env: RECORD_LIST_NAME (e.g. "Schweizer Rekorde") and RECORD_LABEL
// (how one record is called where a new one is announced, e.g. "Schweizer Rekord").
async function getDefaultRecordList () {
  const recordListName = (process.env.RECORD_LIST_NAME || '').trim() || 'Rekorde'
  const recordLabel = (process.env.RECORD_LABEL || '').trim() || 'Rekord'
  const found = await getRecordListByName(recordListName)
  if (found) return found.recordLabel === recordLabel || !process.env.RECORD_LABEL ? found : await updateRecordList(found.id, { recordLabel })
  // a list created with the default name gets the configured name instead of a second list
  const lists = await listRecordLists()
  if (lists.length === 1 && lists[0].recordListName === 'Rekorde') return await updateRecordList(lists[0].id, { recordListName, recordLabel })
  return await insertRecordList({ recordListName, recordLabel })
}

export async function applyCompetitionRecords () {
  await db.query(sql.file('./src/lib/db-migrations/0004-competition-record.sql'))
  await db.query(sql.file('./src/lib/db-migrations/0008-organisations-and-record-lists.sql'))
  if (await countRecordsWithoutList() > 0) await assignRecordsWithoutList((await getDefaultRecordList()).id)

  const recordsFile = (process.env.RECORDS_FILE || '').trim()
  if (!recordsFile) {
    console.log('CompetitionRecord: RECORDS_FILE is not set, no records loaded')
    return
  }
  if (!existsSync(recordsFile)) throw new Error(`RECORDS_FILE: no file at ${resolve(recordsFile)}`)
  const rows = await readCsvFile(recordsFile)
  rows.shift() // remove header
  const recordList = await getDefaultRecordList()
  const categories = await Category(db).find().all()
  const categoryIdByName = Object.fromEntries(categories.map(c => [c.categoryName, c.id]))

  for (const row of rows) {
    const categoryId = categoryIdByName[row[1]]
    if (!categoryId) throw new Error(`${recordsFile}: unknown categoryName ${row[1]}`)
    const now = new Date()
    await db.query(sql`
      INSERT INTO "CompetitionRecord" (
        id, "categoryId", "recordName", "recordGroup", "recordCondition", "recordValue", "recordUnit",
        "teamName", "clubName", "athletes", "eventName", "createdAt", "recordListId"
      ) VALUES (
        ${row[0]}, ${categoryId}, ${row[2]}, ${row[3]}, ${row[4] || null}, ${parseFloat(row[5])}, ${row[6]},
        ${row[7] || null}, ${row[8] || null}, ${row[9] || null}, ${row[10]}, ${now}, ${recordList.id}
      )
      ON CONFLICT (id) DO UPDATE SET
        "categoryId" = EXCLUDED."categoryId", "recordName" = EXCLUDED."recordName", "recordGroup" = EXCLUDED."recordGroup",
        "recordCondition" = EXCLUDED."recordCondition", "recordValue" = EXCLUDED."recordValue", "recordUnit" = EXCLUDED."recordUnit",
        "teamName" = EXCLUDED."teamName", "clubName" = EXCLUDED."clubName", "athletes" = EXCLUDED."athletes",
        "eventName" = EXCLUDED."eventName", "recordListId" = EXCLUDED."recordListId", "updatedAt" = ${now}
    `)
  }
  console.log(`CompetitionRecord: ${rows.length} records loaded from ${recordsFile}`)
}

if (require.main === module) {
  applyCompetitionRecords()
    .catch((err) => { console.error(err); process.exitCode = 1 })
    .finally(() => db.dispose())
}
