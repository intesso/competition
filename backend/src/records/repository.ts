/* eslint-disable camelcase */
import { CompetitionRecord, db } from '../lib/db/database'
import { CompetitionRecord_InsertParameters } from '../lib/db/__generated__'
import { newRecordAttributes, updateRecordAttributes } from '../lib/common'

export async function listCompetitionRecords () {
  return await CompetitionRecord(db).find().orderByAsc('recordName').all()
}

export async function getCompetitionRecordById (id: string) {
  return await CompetitionRecord(db).findOne({ id })
}

export async function findCompetitionRecordByPerformance (performanceId: string, recordGroup: string) {
  return await CompetitionRecord(db).findOne({ performanceId, recordGroup })
}

export async function insertOrUpdateCompetitionRecord (record: Omit<CompetitionRecord_InsertParameters, 'id'>) {
  const found = record.performanceId ? await findCompetitionRecordByPerformance(record.performanceId, record.recordGroup) : null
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
