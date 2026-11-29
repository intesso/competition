import { groupBy, sortBy } from 'lodash'
import { IGetApplicationContext } from '../../applicationContext'
import { findCategoryPointByCategoryId } from '../calculation/repository'
import { bestResult, isBetterResult, rankingDirection, RankingDirection } from '../calculation/rules'
import { PerformanceJudge } from '../tournament/interfaces'
import { CompetitionRecord, ConfirmRecordInput, IRecordContext, NewCompetitionRecord, RecordHolder, RecordList, RecordListInput } from './interfaces'
import {
  deleteCompetitionRecord,
  getCompetitionRecordById,
  insertOrUpdateCompetitionRecord,
  listCompetitionRecords,
  listRecordLists,
  updateRecordList
} from './repository'

// A record group (e.g. "U15") of a category within one list. The category is told by its name: a new version of
// the ruleset has categories with ids of its own, the records of the category go on.
const groupKey = (r: { recordListId: string | null, categoryName?: string, categoryId: string, recordGroup: string }) => `${r.recordListId ?? ''}|${r.categoryName ?? r.categoryId}|${r.recordGroup}`
// how a record is called when its list does not say
export const DEFAULT_RECORD_LABEL = 'Rekord'

export class RecordService implements IRecordContext {
  getApplicationContext
  constructor (getApplicationContext: IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  async listRecords (): Promise<CompetitionRecord[]> {
    const records = (await listCompetitionRecords()) as CompetitionRecord[]
    const lists = Object.fromEntries((await listRecordLists()).map(l => [l.id, l]))
    const result: CompetitionRecord[] = []
    for (const r of await this.withCategoryNames(records)) {
      const list = r.recordListId ? lists[r.recordListId] : undefined
      result.push({
        ...r,
        recordListName: list?.recordListName ?? '',
        recordLabel: list?.recordLabel ?? DEFAULT_RECORD_LABEL
      })
    }
    // the current record of a group is the best one: the highest value, or the lowest where the lower result wins
    const directions = await this.directions(result)
    const best = new Set(Object.values(groupBy(result, groupKey)).map(rs => bestResult(rs, r => r.recordValue, directions[rs[0].categoryId])?.id))
    return result.map(r => ({ ...r, current: best.has(r.id) }))
  }

  // direction of the ranking of the categories of some records
  private async directions (records: CompetitionRecord[]): Promise<{ [categoryId: string]: RankingDirection }> {
    const directions: { [categoryId: string]: RankingDirection } = {}
    for (const r of records) {
      if (!(r.categoryId in directions)) directions[r.categoryId] = rankingDirection(await this.getApplicationContext().judging.getCategory(r.categoryId))
    }
    return directions
  }

  private async withCategoryNames (records: CompetitionRecord[]): Promise<CompetitionRecord[]> {
    const names: { [categoryId: string]: string | undefined } = {}
    for (const r of records) {
      if (!(r.categoryId in names)) names[r.categoryId] = (await this.getApplicationContext().judging.getCategory(r.categoryId))?.categoryName
    }
    return records.map(r => ({ ...r, categoryName: names[r.categoryId] }))
  }

  async listRecordLists (): Promise<RecordList[]> {
    const result: RecordList[] = []
    for (const list of await listRecordLists()) {
      const organiser = list.organiserId ? await this.getApplicationContext().people.getOrganisationById(list.organiserId) : null
      result.push({ id: list.id, organiserId: list.organiserId, organiserName: organiser?.organisationName, recordListName: list.recordListName, recordLabel: list.recordLabel })
    }
    return result
  }

  async updateRecordList (id: string, input: RecordListInput): Promise<RecordList | null> {
    const lists = await listRecordLists()
    const list = lists.find(l => l.id === id)
    if (!list) return null
    const change: RecordListInput = {}
    if (input.recordListName !== undefined) {
      const recordListName = String(input.recordListName).trim()
      if (!recordListName) throw new Error('recordListName is empty')
      if (lists.some(l => l.id !== id && l.recordListName === recordListName)) throw new Error(`a record list with the name "${recordListName}" exists already`)
      change.recordListName = recordListName
    }
    if (input.recordLabel !== undefined) {
      const recordLabel = String(input.recordLabel).trim()
      if (!recordLabel) throw new Error('recordLabel is empty')
      change.recordLabel = recordLabel
    }
    if (input.organiserId !== undefined) {
      if (input.organiserId !== null && !(await this.getApplicationContext().people.getOrganisationById(input.organiserId))) throw new Error('unknown organisation')
      change.organiserId = input.organiserId
    }
    await updateRecordList(id, change)
    return (await this.listRecordLists()).find(l => l.id === id) ?? null
  }

  // Records broken in this tournament. Derived from the category points every time, so corrections by the
  // judges are reflected immediately. Only performances where all planned judges have submitted count.
  async listNewRecords (tournamentId: string): Promise<NewCompetitionRecord[]> {
    const ctx = this.getApplicationContext()
    const tournament = await ctx.tournament.getTournament(tournamentId)
    if (!tournament) return []
    // The lists of the organiser of the tournament apply, and the lists that belong to nobody in particular.
    // A tournament without an organiser is compared with every list.
    const organiserId = (tournament as { organiserId?: string | null }).organiserId ?? null
    const lists = Object.fromEntries((await listRecordLists()).map(l => [l.id, l]))
    const applies = (r: CompetitionRecord) => {
      const list = r.recordListId ? lists[r.recordListId] : undefined
      return !organiserId || !list || !list.organiserId || list.organiserId === organiserId
    }
    const records = await this.withCategoryNames(((await listCompetitionRecords()) as CompetitionRecord[]).filter(applies))
    const groups = groupBy(records, groupKey)
    const rulesetId = (tournament as { rulesetId?: string | null }).rulesetId ?? null

    const result: NewCompetitionRecord[] = []
    const pointsByCategory: { [categoryId: string]: Awaited<ReturnType<typeof findCategoryPointByCategoryId>> } = {}

    for (const groupRecords of Object.values(groups)) {
      // the record before this tournament
      const groupDirection = rankingDirection(await ctx.judging.getCategory(groupRecords[0].categoryId))
      const baseline = bestResult(groupRecords.filter(r => r.tournamentId !== tournamentId), r => r.recordValue, groupDirection)
      if (!baseline) continue
      const { recordGroup } = baseline
      const recordListId = baseline.recordListId ?? null
      const list = recordListId ? lists[recordListId] : undefined
      // the category of this name in the ruleset the tournament is judged by
      const category = baseline.categoryName ? await ctx.judging.getCategoryByName(baseline.categoryName, rulesetId) : await ctx.judging.getCategory(baseline.categoryId)
      if (!category) continue
      const categoryId = category.id
      const direction = rankingDirection(category)
      pointsByCategory[categoryId] = pointsByCategory[categoryId] || await findCategoryPointByCategoryId(tournamentId, categoryId)

      // in the order they were achieved
      const candidates = sortBy(
        pointsByCategory[categoryId].filter(p => !p.disqualified && p.categoryPoint !== null && isBetterResult(p.categoryPoint, baseline.recordValue, direction)),
        p => (p.updatedAt || p.createdAt || new Date(0)).getTime()
      )

      let holder: RecordHolder = { value: baseline.recordValue, teamName: baseline.teamName, clubName: baseline.clubName, eventName: baseline.eventName }
      const entries: NewCompetitionRecord[] = []
      for (const p of candidates) {
        const value = p.categoryPoint as number
        if (!isBetterResult(value, holder.value, direction)) continue
        const performance = await ctx.tournament.getPerformance(p.performanceId)
        if (!performance || !judgingComplete(performance.judges, p.criteriaPoints)) continue
        const performer = await ctx.tournament.getPerformer(p.performerId)
        const club = await ctx.people.getClubById(performance.clubId)
        const location = await ctx.tournament.getLocation(performance.locationId)
        const confirmedRecord = groupRecords.find(r => r.performanceId === p.performanceId)
        entries.push({
          key: `${p.performanceId}|${recordListId ?? ''}|${recordGroup}`,
          recordListId,
          recordListName: list?.recordListName ?? '',
          recordLabel: list?.recordLabel ?? DEFAULT_RECORD_LABEL,
          categoryId,
          categoryName: category?.categoryName || '',
          recordName: baseline.recordName,
          recordGroup,
          recordCondition: baseline.recordCondition,
          recordUnit: baseline.recordUnit,
          value,
          improvement: Math.abs(value - holder.value),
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
    const found = newRecords.find(r => r.performanceId === input.performanceId && r.recordGroup === input.recordGroup &&
      (input.recordListId === undefined || (input.recordListId ?? null) === r.recordListId))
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
      performanceId: found.performanceId,
      recordListId: found.recordListId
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
