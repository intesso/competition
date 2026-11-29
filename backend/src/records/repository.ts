/* eslint-disable camelcase */
import { CompetitionRecord, db, RecordList, sql } from '../lib/db/database'
import { CompetitionRecord_InsertParameters } from '../lib/db/__generated__'
import { newRecordAttributes, updateRecordAttributes } from '../lib/common'

export async function listCompetitionRecords () {
  return await CompetitionRecord(db).find().orderByAsc('recordName').all()
}

export async function getCompetitionRecordById (id: string) {
  return await CompetitionRecord(db).findOne({ id })
}

export async function findCompetitionRecordByPerformance (performanceId: string, recordGroup: string, recordListId: string | null) {
  return await CompetitionRecord(db).findOne({ performanceId, recordGroup, recordListId })
}

// Record lists: the records of an organiser, e.g. the Swiss records or the records of a cup.
export async function listRecordLists () {
  return await RecordList(db).find().orderByAsc('recordListName').all()
}

export async function getRecordListByName (recordListName: string) {
  return await RecordList(db).findOne({ recordListName })
}

export async function insertRecordList (recordList: { recordListName: string, recordLabel: string, organiserId?: string | null }) {
  const [inserted] = await RecordList(db).insert({ ...recordList, ...newRecordAttributes() })
  return inserted
}

export async function updateRecordList (id: string, recordList: { recordListName?: string, recordLabel?: string, organiserId?: string | null }) {
  const [updated] = await RecordList(db).update({ id }, { ...recordList, ...updateRecordAttributes() })
  return updated
}

// every record belongs to a list: records without one go to the given list
export async function assignRecordsWithoutList (recordListId: string) {
  await db.query(sql`UPDATE "CompetitionRecord" SET "recordListId" = ${recordListId} WHERE "recordListId" IS NULL`)
}

export async function countRecordsWithoutList () {
  const [row] = await db.query(sql`SELECT count(*)::int AS count FROM "CompetitionRecord" WHERE "recordListId" IS NULL`)
  return row.count as number
}

export async function insertOrUpdateCompetitionRecord (record: Omit<CompetitionRecord_InsertParameters, 'id'>) {
  const found = record.performanceId ? await findCompetitionRecordByPerformance(record.performanceId, record.recordGroup, record.recordListId ?? null) : null
  if (found) {
    const [updated] = await CompetitionRecord(db).update({ id: found.id }, { ...record, ...updateRecordAttributes() })
    return updated
  }
  const [inserted] = await CompetitionRecord(db).insert({ ...record, ...newRecordAttributes() })
  return inserted
}

export async function deleteCompetitionRecord (id: string) {
  return await CompetitionRecord(db).delete({ id })
}
