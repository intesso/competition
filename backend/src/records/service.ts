import { groupBy, maxBy, sortBy } from 'lodash'
import { IGetApplicationContext } from '../../applicationContext'
import { findCategoryPointByCategoryId } from '../calculation/repository'
import { PerformanceJudge } from '../tournament/interfaces'
import { CompetitionRecord, ConfirmRecordInput, IRecordContext, NewCompetitionRecord, RecordHolder } from './interfaces'
import {
  deleteCompetitionRecord,
  getCompetitionRecordById,
  insertOrUpdateCompetitionRecord,
  listCompetitionRecords
} from './repository'

const groupKey = (r: { categoryId: string, recordGroup: string }) => `${r.categoryId}|${r.recordGroup}`

export class RecordService implements IRecordContext {
  getApplicationContext
  constructor (getApplicationContext: IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  async listRecords (): Promise<CompetitionRecord[]> {
    const records = (await listCompetitionRecords()) as CompetitionRecord[]
    const best = new Set(Object.values(groupBy(records, groupKey)).map(rs => maxBy(rs, 'recordValue')?.id))
    const result: CompetitionRecord[] = []
    for (const r of records) {
      const category = await this.getApplicationContext().judging.getCategory(r.categoryId)
      result.push({ ...r, categoryName: category?.categoryName, current: best.has(r.id) })
    }
    return result
  }

  // Records broken in this tournament. Derived from the category points every time, so corrections by the
  // judges are reflected immediately. Only performances where all planned judges have submitted count.
  async listNewRecords (tournamentId: string): Promise<NewCompetitionRecord[]> {
    const ctx = this.getApplicationContext()
    const records = (await listCompetitionRecords()) as CompetitionRecord[]
    const groups = groupBy(records, groupKey)
    const tournament = await ctx.tournament.getTournament(tournamentId)
    if (!tournament) return []

    const result: NewCompetitionRecord[] = []
    const pointsByCategory: { [categoryId: string]: Awaited<ReturnType<typeof findCategoryPointByCategoryId>> } = {}

    for (const groupRecords of Object.values(groups)) {
      // the record before this tournament
      const baseline = maxBy(groupRecords.filter(r => r.tournamentId !== tournamentId), 'recordValue')
      if (!baseline) continue
      const { categoryId, recordGroup } = baseline
      const category = await ctx.judging.getCategory(categoryId)
      pointsByCategory[categoryId] = pointsByCategory[categoryId] || await findCategoryPointByCategoryId(tournamentId, categoryId)

      // in the order they were achieved
      const candidates = sortBy(
        pointsByCategory[categoryId].filter(p => !p.disqualified && p.categoryPoint !== null && p.categoryPoint > baseline.recordValue),
        p => (p.updatedAt || p.createdAt || new Date(0)).getTime()
      )

      let holder: RecordHolder = { value: baseline.recordValue, teamName: baseline.teamName, clubName: baseline.clubName, eventName: baseline.eventName }
      const entries: NewCompetitionRecord[] = []
      for (const p of candidates) {
        const value = p.categoryPoint as number
        if (value <= holder.value) continue
        const performance = await ctx.tournament.getPerformance(p.performanceId)
        if (!performance || !judgingComplete(performance.judges, p.criteriaPoints)) continue
        const performer = await ctx.tournament.getPerformer(p.performerId)
        const club = await ctx.people.getClubById(performance.clubId)
        const location = await ctx.tournament.getLocation(performance.locationId)
        const confirmedRecord = groupRecords.find(r => r.performanceId === p.performanceId)
        entries.push({
          key: `${p.performanceId}|${recordGroup}`,
          categoryId,
          categoryName: category?.categoryName || '',
          recordName: baseline.recordName,
          recordGroup,
          recordCondition: baseline.recordCondition,
          recordUnit: baseline.recordUnit,
          value,
          improvement: value - holder.value,
          previous: holder,
          performanceId: p.performanceId,
          performanceName: performance.performanceName,
          performerName: performer?.performerName || '',
          clubName: club?.clubName || '',
          slotNumber: performance.slotNumber ?? null,
          locationName: location?.locationName || '',
          achievedAt: (p.updatedAt || p.createdAt || new Date()).toISOString(),
          stillRecord: false,
          confirmed: !!confirmedRecord,
          confirmedRecordId: confirmedRecord?.id || null
        })
        holder = { value, teamName: performer?.performerName || null, clubName: club?.clubName || null, eventName: tournament.tournamentName }
      }
      if (entries.length) entries[entries.length - 1].stillRecord = true
      result.push(...entries)
    }
    return sortBy(result, r => r.achievedAt).reverse()
  }

  async confirmNewRecord (tournamentId: string, input: ConfirmRecordInput): Promise<CompetitionRecord | null> {
    const newRecords = await this.listNewRecords(tournamentId)
    const found = newRecords.find(r => r.performanceId === input.performanceId && r.recordGroup === input.recordGroup)
    if (!found) return null
    const tournament = await this.getApplicationContext().tournament.getTournament(tournamentId)
    const saved = await insertOrUpdateCompetitionRecord({
      categoryId: found.categoryId,
      recordName: found.recordName,
      recordGroup: found.recordGroup,
      recordCondition: found.recordCondition,
      recordValue: found.value,
      recordUnit: found.recordUnit,
      teamName: found.performerName,
      clubName: found.clubName,
      athletes: null,
      eventName: tournament?.tournamentName || '',
      tournamentId,
      performanceId: found.performanceId
    })
    return saved as CompetitionRecord
  }

  // only records confirmed in a tournament can be removed, the master data stays
  async removeConfirmedRecord (id: string): Promise<boolean> {
    const record = await getCompetitionRecordById(id)
    if (!record || !record.performanceId) return false
    await deleteCompetitionRecord(id)
    return true
  }
}

// all judges planned for the performance have submitted (they appear in the stored criteria points);
// without a plan at least 3 judges are needed
function judgingComplete (plannedJudges: PerformanceJudge[] | null | undefined, criteriaPoints: unknown): boolean {
  const submitted = new Set<string>()
  let maxJudges = 0
  for (const criteria of Object.values((criteriaPoints || {}) as { [name: string]: { judges?: { judgeId: string }[] } })) {
    const judges = criteria?.judges || []
    maxJudges = Math.max(maxJudges, judges.length)
    judges.forEach(j => submitted.add(j.judgeId))
  }
  if (plannedJudges && plannedJudges.length) return plannedJudges.every(j => submitted.has(j.judgeId))
  return maxJudges >= 3
}
