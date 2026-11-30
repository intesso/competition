import _ from 'lodash'
import { IGetApplicationContext } from '../../applicationContext'
import { Id, newRecordAttributes } from '../lib/common'
import { TournamentQueue } from '../lib/db/__generated__'
// TODO only access other modules via service (use applicationContext)
import { insertAddress, insertAthlete, insertJudge, insertPerson } from '../people/repository'
import {
  Location,
  Performance,
  Slot,
  TournamentAndAddress,
  ITournamentContext,
  Tournament,
  TournamentAthlete,
  TournamentJudge,
  Performer,
  TournamentPlan,
  TournamentPlanDetails,
  PerformanceJudge,
  CurrentQueueUIResponse,
  QueueRun,
  QueueRunPerformanceJudge,
  CurrentTournamentQueue,
  TournamentQueueMode,
  ManagedPlan,
  PlanInput,
  PlanResult
} from './interfaces'
import { readCsv } from '../lib/db/csv-import'
import { comparePlan, groupPlanRows, PlannedPerformance, PlanPreview, planToCsv } from './plan'
import { applyPlanChanges, findPerformancesWithRecords, findStoredPlan, PlanChangeSet } from './planRepository'
import {
  deleteLocation,
  deleteTournamentQueueForTournamentId,
  findAllTournaments,
  findAllTournamentSlots,
  findLocationsByTournamentId,
  findPerformances,
  findPerformer,
  findTournamentAthletesAndPerson,
  findTournamentByTournamentName,
  findTournamentJudgesAndPerson,
  findTournamentPlan,
  getDistinctTorunamentCategories,
  getLocationById,
  getPerformance,
  getPerformanceById,
  getPerformerById,
  getPerformerByName,
  getTournamentAthleteAndPerson,
  getTournamentById,
  updateTournamentOrganisations,
  getTournamentByName,
  getTournamentJudgeAndPerson,
  getTournamentQueueByTournamentId,
  insertLocation,
  insertOrUpdateLocation,
  insertOrUpdatePerformance,
  insertOrUpdatePerformer,
  insertOrUpdateSlot,
  insertOrUpdateTournamentQueue,
  insertPerformance,
  insertPerformer,
  insertSlot,
  insertTournament,
  insertTournamentAthlete,
  insertTournamentJudge,
  updateLocation,
  updatePerformance
} from './repository'

export class TournamentService implements ITournamentContext {
  tournamentQueueMode: TournamentQueueMode = 'normal'
  getApplicationContext
  constructor (getApplicationContext: IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  async listTournaments (): Promise<(Tournament & Id)[]> {
    const tournaments = await findAllTournaments()
    return tournaments
  }

  async getTournament (id: string): Promise<(Tournament & Id) | null> {
    return await getTournamentById(id)
  }

  async listTournamentCategories (tournamentId: string): Promise<string[]> {
    return await getDistinctTorunamentCategories(tournamentId)
  }

  async getTournamentByName (tournamentName: string): Promise<(Tournament & Id) | null> {
    return await getTournamentByName(tournamentName)
  }

  async listSlots (tournamentId: string): Promise<Slot[]> {
    const slots = await findAllTournamentSlots(tournamentId)
    return slots
  }

  async addTournament (t: TournamentAndAddress): Promise<TournamentAndAddress & Id> {
    const address = await insertAddress({
      street: t.street,
      houseNumber: t.houseNumber,
      zipCode: t.zipCode,
      city: t.city,
      country: t.country
    })

    const tournament = await insertTournament({
      addressId: address.id,
      tournamentName: t.tournamentName,
      competition: t.competition,
      tournamentStartTime: t.tournamentStartTime,
      tournamentEndTime: t.tournamentEndTime,
      organiserId: await this.checkOrganisation(t.organiserId),
      hostId: await this.checkOrganisation(t.hostId),
      rulesetId: await this.checkRuleset(t.rulesetId)
    })
    return { ...t, id: tournament.id }
  }

  // The ruleset a tournament is judged by. It can only be changed while the tournament has no performances:
  // they belong to categories of its ruleset.
  async setTournamentRuleset (tournamentId: string, rulesetId: string): Promise<(Tournament & Id) | null> {
    const tournament = await getTournamentById(tournamentId)
    if (!tournament) return null
    const checked = await this.checkRuleset(rulesetId)
    if (checked === (tournament as { rulesetId?: string | null }).rulesetId) return tournament
    if ((await findPerformances({ tournamentId })).length > 0) {
      throw new Error('the tournament has performances: they belong to categories of its ruleset, so the ruleset cannot be changed any more')
    }
    return await updateTournamentOrganisations(tournamentId, { rulesetId: checked })
  }

  // an unknown ruleset is refused; not given: the current ruleset
  private async checkRuleset (id: string | null | undefined): Promise<string | null> {
    const rulesets = await this.getApplicationContext().judging.listRulesets()
    if (id === null || id === undefined || id === '') return rulesets.find(r => r.current)?.id ?? null
    const ruleset = rulesets.find(r => r.id === id)
    if (!ruleset) throw new Error(`unknown ruleset: ${id}`)
    return ruleset.id
  }

  // The organiser owns the tournament, its ruleset and its records; the host carries it out at its venue.
  // Both are organisations; null: not set.
  async setTournamentOrganisations (tournamentId: string, input: { organiserId?: string | null, hostId?: string | null }): Promise<(Tournament & Id) | null> {
    const tournament = await getTournamentById(tournamentId)
    if (!tournament) return null
    const change: { organiserId?: string | null, hostId?: string | null } = {}
    if (input.organiserId !== undefined) change.organiserId = await this.checkOrganisation(input.organiserId)
    if (input.hostId !== undefined) change.hostId = await this.checkOrganisation(input.hostId)
    return await updateTournamentOrganisations(tournamentId, change)
  }

  private async checkOrganisation (id: string | null | undefined): Promise<string | null> {
    if (id === null || id === undefined || id === '') return null
    const organisation = await this.getApplicationContext().people.getOrganisationById(id)
    if (!organisation) throw new Error(`unknown organisation: ${id}`)
    return organisation.id
  }

  async addSlot (s: Slot): Promise<Slot | null> {
    const insertedSlot = await insertSlot(s)
    return insertedSlot
  }

  async addLocation (l: Omit<Location, 'id'>): Promise<Location | null> {
    const location = await insertLocation(l)
    return { ...l, id: location.id }
  }

  async modifyLocation (l: Location & Id): Promise<Location | null> {
    return await updateLocation(l)
  }

  async removeLocation (l: Location & Id): Promise<void> {
    return await deleteLocation(l)
  }

  async listLocations (tournamentId: string): Promise<Location[]> {
    const locations = await findLocationsByTournamentId(tournamentId)
    return locations
  }

  async getLocation (id: string): Promise<Location | null> {
    const locations = await getLocationById(id)
    return locations
  }

  async addPerformer (p: Performer): Promise<(Performer & Id) | null> {
    const performance = await insertPerformer({
      ...p,
      ...newRecordAttributes()
    })
    return { ...p, id: performance.id }
  }

  async getPerformer (id: string): Promise<(Performer & Id) | null> {
    return await getPerformerById(id)
  }

  async getPerformerByName (tournamentId: string, performerName: string): Promise<(Performer & Id) | null> {
    return await getPerformerByName(tournamentId, performerName)
  }

  async listPerformer (tournamentId: string): Promise<(Performer & Id)[]> {
    return await findPerformer({ tournamentId })
  }

  async addPerformance (p: Performance): Promise<(Performance & Id) | null> {
    const performance = await insertPerformance({
      ...p,
      ...newRecordAttributes()
    })

    return { ...p, id: performance.id }
  }

  async listPerformances (tournamentId: string): Promise<(Performance & Id)[]> {
    return await findPerformances({ tournamentId })
  }

  async getPerformance (id: string): Promise<(Performance & Id) | null> {
    return await getPerformanceById(id)
  }

  async getPerformanceByName (tournamentId: string, performanceName: string): Promise<(Performance & Id) | null> {
    return await getPerformance(tournamentId, performanceName)
  }

  async addTournamentAthlete (a: TournamentAthlete): Promise<TournamentAthlete> {
    const person = await insertPerson(a)
    const athlete = await insertAthlete({ personId: person.id })
    const tournamentAthlete = await insertTournamentAthlete({ tournamentId: a.tournamentId, athleteId: athlete.id })
    return { ...a, ...tournamentAthlete }
  }

  async getTournamentAthlete (id: string): Promise<(TournamentAthlete & Id) | null> {
    return await getTournamentAthleteAndPerson(id)
  }

  async listTournamentAthletes (tournamentId: string): Promise<TournamentJudge[]> {
    return await findTournamentAthletesAndPerson(tournamentId)
  }

  async addTournamentJudge (j: TournamentJudge): Promise<TournamentJudge> {
    const person = await insertPerson(j)
    const judge = await insertJudge({ personId: person.id })
    const tournamentJudge = await insertTournamentJudge({ tournamentId: j.tournamentId, judgeId: judge.id })
    return { ...j, ...tournamentJudge }
  }

  async getTournamentJudge (id: string): Promise<(TournamentJudge & Id) | null> {
    return await getTournamentJudgeAndPerson(id)
  }

  async listTournamentJudges (tournamentId: string): Promise<TournamentJudge[]> {
    return await findTournamentJudgesAndPerson(tournamentId)
  }

  async planTournament (tournamentPlan: TournamentPlan[]): Promise<TournamentPlan[] | null> {
    const groupedByPerformance = _(tournamentPlan)
      .groupBy('performanceName')
      .map((items: TournamentPlan[], performanceName: string) => ({
        tournamentName: items[0].tournamentName,
        slotNumber: items[0].slotNumber,
        locationName: items[0].locationName,
        categoryName: items[0].categoryName,
        performerName: items[0].performerName,
        performerNumber: items[0].performerNumber,
        clubName: items[0].clubName,
        performanceName,
        judges: items.map((it) => ({
          judgeId: it.judgeDevice,
          judgeName: it.judgeName,
          criteriaName: it.criteriaName
        }))
      }))

    // precondition
    if (groupedByPerformance.size() < 1) {
      throw new Error('no performance provided')
    }

    // tournament
    const tournamentName = groupedByPerformance.get(0).tournamentName
    let tournament = await findTournamentByTournamentName(tournamentName)
    if (!tournament) {
      tournament = await insertTournament({
        tournamentName,
        tournamentEndTime: new Date(),
        tournamentStartTime: new Date(),
        // a new tournament is judged by the current ruleset
        rulesetId: (await this.getApplicationContext().judging.getCurrentRuleset())?.id ?? null
      })
    }
    // the categories of the plan are those of the ruleset the tournament is judged by
    const rulesetId = (tournament as { rulesetId?: string | null }).rulesetId ?? null

    // iterate over grouped performance plan
    const ctx = this.getApplicationContext()
    const planArray = groupedByPerformance.toJSON()
    for await (const plan of planArray) {
      // slot
      const slot = await insertOrUpdateSlot({
        tournamentId: tournament.id,
        slotNumber: typeof plan.slotNumber === 'string' ? parseInt(plan.slotNumber) : plan.slotNumber
      })

      // location
      const location = await insertOrUpdateLocation({
        tournamentId: tournament.id,
        locationName: plan.locationName
      })

      // club
      let club = await ctx.people.getClubByName(plan.clubName)
      if (!club) {
        club = await ctx.people.addClub({
          clubName: plan.clubName,
          associationId: null
        })
      }

      // performer
      const performer = await insertOrUpdatePerformer({
        tournamentId: tournament.id,
        performerName: plan.performerName,
        performerNumber:
          typeof plan.performerNumber === 'string' ? parseInt(plan.performerNumber) : plan.performerNumber,
        tournamentAthletes: []
      })

      // category
      const category = await ctx.judging.getCategoryByName(plan.categoryName, rulesetId)
      if (!category) {
        throw new Error(`no category found with name: ${plan.categoryName}`)
      }

      // performance
      await insertOrUpdatePerformance({
        tournamentId: tournament.id,
        performanceName: plan.performanceName,
        categoryId: category.id,
        clubId: club.id,
        slotNumber: slot.slotNumber,
        locationId: location.id,
        performerId: performer.id,
        judges: plan.judges
      })
    }

    // the plan of the current slot may have changed
    ctx.live.invalidate(tournament.id)
    return tournamentPlan
  }

  // ---------- managing the plan (see plan.ts) ----------

  private async planContext (tournamentId: string) {
    const tournament = await getTournamentById(tournamentId)
    if (!tournament) return null
    const rulesetId = (tournament as { rulesetId?: string | null }).rulesetId ?? null
    const categories = ((await this.getApplicationContext().judging.listCategories(rulesetId)) ?? []).map(c => c.categoryName)
    return { tournament, rulesetId, categories, stored: await findStoredPlan(tournamentId) }
  }

  async getManagedPlan (tournamentId: string): Promise<ManagedPlan | null> {
    const context = await this.planContext(tournamentId)
    if (!context) return null
    return { tournamentId, tournamentName: context.tournament.tournamentName, categories: context.categories.sort(), performances: context.stored }
  }

  private readPlanInput (input: PlanInput, tournamentName: string) {
    let rows: Partial<TournamentPlan>[] = []
    const errors: string[] = []
    if (typeof input.csv === 'string') {
      try {
        rows = readCsv<Partial<TournamentPlan>[]>(input.csv.replace(/^\uFEFF/, ''))
      } catch (error) {
        errors.push(`the file is not a csv file: ${error instanceof Error ? error.message : error}`)
      }
    } else if (Array.isArray(input.rows)) {
      rows = input.rows
    }
    const grouped = groupPlanRows(rows)
    errors.push(...grouped.errors)
    if (!grouped.performances.length && !errors.length) errors.push(grouped.unscheduled.length ? 'the plan holds no performance with a slot and a field yet' : 'the plan holds no performance')
    // a plan of another tournament is not applied to this one
    const others = [...new Set(rows.map(r => String(r.tournamentName ?? '').trim()).filter(name => name && name !== tournamentName))]
    if (others.length) errors.push(`the file is the plan of "${others.join('", "')}", not of "${tournamentName}"`)
    return { performances: grouped.performances, errors, unscheduled: grouped.unscheduled }
  }

  async previewPlan (tournamentId: string, input: PlanInput): Promise<PlanPreview | null> {
    const context = await this.planContext(tournamentId)
    if (!context) return null
    const { performances, errors, unscheduled } = this.readPlanInput(input, context.tournament.tournamentName)
    const preview = comparePlan(context.stored, performances, { categories: new Set(context.categories), removeMissing: input.removeMissing !== false, errors })
    preview.unscheduled = unscheduled
    // a record that was confirmed in the tournament belongs to its performance
    const withRecords = await findPerformancesWithRecords(preview.removed.map(p => p.performanceId))
    for (const p of preview.removed.filter(r => withRecords.includes(r.performanceId))) {
      preview.errors.push(`"${p.performanceName}" holds a confirmed record: remove the record before the performance`)
    }
    return preview
  }

  async applyPlan (tournamentId: string, input: PlanInput): Promise<PlanResult | null> {
    const context = await this.planContext(tournamentId)
    if (!context) return null
    const { performances } = this.readPlanInput(input, context.tournament.tournamentName)
    const preview = (await this.previewPlan(tournamentId, input)) as PlanPreview
    return await this.applyPreview(tournamentId, context.rulesetId, preview, performances, [], input.confirmJudgements === true)
  }

  private async applyPreview (tournamentId: string, rulesetId: string | null, preview: PlanPreview, planned: PlannedPerformance[], rename: PlanChangeSet['rename'], confirmJudgements: boolean): Promise<PlanResult> {
    if (preview.errors.length) return { applied: false, needsConfirmation: false, preview }
    if (preview.losingJudgements.length && !confirmJudgements) return { applied: false, needsConfirmation: true, preview }
    const byName = new Map(planned.map(p => [p.performanceName, p]))
    await applyPlanChanges({
      tournamentId,
      rulesetId,
      rename,
      save: [...preview.added, ...preview.changed.map(c => byName.get(c.performanceName) as PlannedPerformance)],
      resetJudgements: preview.changed.filter(c => c.losesJudgements).map(c => c.performanceId),
      remove: preview.removed.map(p => p.performanceId)
    })
    // the plan of the current slot may have changed
    this.getApplicationContext().live.invalidate(tournamentId)
    // starts that are planned now get the music their team handed in with the registration
    this.getApplicationContext().registration.attachMusic(tournamentId).catch(error => console.error('music of the registration could not be attached:', error))
    return { applied: true, needsConfirmation: false, preview }
  }

  // One performance of the plan: a new one (performanceId null) or a change of a stored one.
  async savePlannedPerformance (tournamentId: string, performanceId: string | null, performance: Partial<PlannedPerformance>, confirmJudgements = false): Promise<PlanResult | null> {
    const context = await this.planContext(tournamentId)
    if (!context) return null
    const judges = Array.isArray(performance.judges) ? performance.judges : []
    const base = { ...performance, tournamentName: context.tournament.tournamentName } as unknown as Partial<TournamentPlan>
    const rows: Partial<TournamentPlan>[] = judges.length
      ? judges.map(j => ({ ...base, judgeDevice: j.judgeId, judgeName: j.judgeName, criteriaName: j.criteriaName }))
      : [base]
    const { performances, errors } = this.readPlanInput({ rows }, context.tournament.tournamentName)
    const planned = performances[0]
    let stored = context.stored
    const rename: PlanChangeSet['rename'] = []
    if (performanceId) {
      const current = stored.find(s => s.performanceId === performanceId)
      if (!current) return null
      if (planned && planned.performanceName !== current.performanceName) {
        if (current.judged) errors.push(`"${current.performanceName}" has judgements: its name cannot be changed any more`)
        if (stored.some(s => s.performanceName === planned.performanceName)) errors.push(`a performance with the name "${planned.performanceName}" exists already`)
        rename.push({ performanceId, performanceName: planned.performanceName })
        stored = stored.map(s => (s.performanceId === performanceId ? { ...s, performanceName: planned.performanceName } : s))
      }
    } else if (planned && stored.some(s => s.performanceName === planned.performanceName)) {
      errors.push(`a performance with the name "${planned.performanceName}" exists already`)
    }
    const preview = comparePlan(stored, performances, { categories: new Set(context.categories), removeMissing: false, errors })
    // a new name alone is a change too
    if (rename.length && planned && !preview.errors.length && !preview.changed.length) {
      preview.unchanged = 0
      preview.changed.push({ performanceName: planned.performanceName, performanceId: performanceId as string, judged: false, changes: [], losesJudgements: false })
    }
    return await this.applyPreview(tournamentId, context.rulesetId, preview, performances, rename, confirmJudgements)
  }

  async removePlannedPerformance (tournamentId: string, performanceId: string, confirmJudgements = false): Promise<PlanResult | null> {
    const context = await this.planContext(tournamentId)
    const current = context?.stored.find(s => s.performanceId === performanceId)
    if (!context || !current) return null
    const preview: PlanPreview = { errors: [], added: [], changed: [], removed: [current], unchanged: 0, losingJudgements: current.judged ? [current.performanceName] : [] }
    if ((await findPerformancesWithRecords([performanceId])).length) preview.errors.push(`"${current.performanceName}" holds a confirmed record: remove the record before the performance`)
    return await this.applyPreview(tournamentId, context.rulesetId, preview, [], [], confirmJudgements)
  }

  async exportPlanCsv (tournamentId: string): Promise<{ fileName: string, csv: string } | null> {
    const context = await this.planContext(tournamentId)
    if (!context) return null
    const name = context.tournament.tournamentName
    return { fileName: `Tournament_${name.replace(/[^A-Za-z0-9äöüÄÖÜ_-]+/g, '_')}.csv`, csv: planToCsv(name, context.stored) }
  }

  async getTournamentPlan (tournamentId: string): Promise<TournamentPlanDetails[] | null> {
    const tournamentPlan = await findTournamentPlan(tournamentId)
    return tournamentPlan
  }

  async setTournamentQueueMode (tournamentId: string, mode: TournamentQueueMode) {
    try {
      this.tournamentQueueMode = mode
      const tournamentQueue = (await getTournamentQueueByTournamentId(tournamentId)) || { tournamentId } as TournamentQueue
      return tournamentQueue
    } catch (error) {
      console.error(error)
      return null
    }
  }

  async setTournamentQueueSlot (tournamentId: string, slotNumber: number) {
    try {
      const tournamentQueue = (await getTournamentQueueByTournamentId(tournamentId)) || { tournamentId } as TournamentQueue
      const newSlot = slotNumber
      const runs = await this.prepareRuns(tournamentId, tournamentQueue, newSlot)
      const updatedTournamentQueue = await insertOrUpdateTournamentQueue({ ...tournamentQueue, slotNumber: newSlot, runs })
      this.getApplicationContext().live.onQueueChanged(tournamentId)
      // a slot is over: the state goes to the backup folder and to the spare computer
      this.getApplicationContext().snapshots.onSlotChanged(tournamentId, newSlot)
      return updatedTournamentQueue
    } catch (error) {
      console.error(error)
      return null
    }
  }

  async moveTournamentQueueToNextSlot (tournamentId: string): Promise<TournamentQueue | null> {
    return await this.moveTournamentQueueSlot(tournamentId, 1)
  }

  async moveTournamentQueueToPreviousSlot (tournamentId: string): Promise<TournamentQueue | null> {
    return await this.moveTournamentQueueSlot(tournamentId, -1)
  }

  async moveTournamentQueueSlot (tournamentId: string, steps: number): Promise<TournamentQueue | null> {
    try {
      const tournamentQueue = (await getTournamentQueueByTournamentId(tournamentId)) || { tournamentId } as TournamentQueue
      const newSlot = (tournamentQueue.slotNumber || 0) + steps
      const runs = await this.prepareRuns(tournamentId, tournamentQueue, newSlot)
      const updatedTournamentQueue = await insertOrUpdateTournamentQueue({ ...tournamentQueue, slotNumber: newSlot, runs })
      this.getApplicationContext().live.onQueueChanged(tournamentId)
      // a slot is over: the state goes to the backup folder and to the spare computer
      this.getApplicationContext().snapshots.onSlotChanged(tournamentId, newSlot)
      return updatedTournamentQueue
    } catch (error) {
      console.error(error)
      return null
    }
  }

  async prepareRuns (tournamentId: string, tournamentQueue: TournamentQueue, slotNumber: number) {
    const newRuns = (tournamentQueue.runs as QueueRun[] || [] as QueueRun[])
    const currentQueueStatus = await this.getCurrentTournamentQueue(tournamentId)
    newRuns.push({
      slotNumber,
      slotStart: new Date().toISOString(),
      status: currentQueueStatus?.status || null
    })
    return newRuns
  }

  async getCurrentTournamentQueue (tournamentId: string): Promise<CurrentTournamentQueue | null> {
    try {
      // 0. check parameters
      if (!tournamentId) {
        return null
      }
      // 1. get tournamentQueue
      const tournamentQueue = await getTournamentQueueByTournamentId(tournamentId)
      if (!tournamentQueue) {
        return null
      }
      // 2. get performances with tournamentId and current slotNumber
      const performances = await findPerformances({ tournamentId, slotNumber: tournamentQueue.slotNumber })

      // create lookup with planned judges for performance
      const judgesPlanned: {[key: string]: QueueRunPerformanceJudge} = {}
      performances.forEach((p) => {
        if (p.judges?.length) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          p.judges.forEach((j: PerformanceJudge) => {
            judgesPlanned[j.judgeId] = { ...j, sent: null }
          })
        }
      })

      // 3. get rawPoints for performances & set plannedJudge for the judgeIds to true, that sent rawPoints
      for (const performance of performances) {
        const rawPoints = await this.getApplicationContext().judging.listRawPoints(performance.id)
        rawPoints.forEach(p => {
          judgesPlanned[p.judgeId] = { ...judgesPlanned[p.judgeId], sent: p.timestamp?.toString() || 'true' }
        })
      }

      // 4. add what the judge devices report about inputs that are not submitted (live, from memory)
      const live = await this.getApplicationContext().live.getSlotView(tournamentId)
      live?.judges.forEach(j => {
        if (judgesPlanned[j.judgeId]) {
          judgesPlanned[j.judgeId] = { ...judgesPlanned[j.judgeId], state: j.state, connected: j.connected }
        }
      })

      return { ...tournamentQueue, status: Object.values(judgesPlanned), mode: this.tournamentQueueMode }
    } catch (error) {
      console.error(error)
      return null
    }
  }

  // viewer: somebody looks at the screen of a judge (admin), this is not the judge device itself
  async getCurrentTournamentQueueForJudge (tournamentId: string, judgeId: string, viewer = false): Promise<CurrentQueueUIResponse | null> {
    try {
      // 0. check parameters
      if (!tournamentId || !judgeId) {
        return null
      }
      if (!viewer) {
        this.getApplicationContext().live.seen(tournamentId, judgeId)
      }
      // 1. get tournamentQueue
      const tournamentQueue = await getTournamentQueueByTournamentId(tournamentId)
      if (!tournamentQueue) {
        return null
      }
      // 2. get performances with tournamentId and current slotNumber
      const performances = await findPerformances({ tournamentId, slotNumber: tournamentQueue.slotNumber })
      // 3. search performance with judgeId
      let criteriaName = ''
      let judgeName = ''
      const performance = performances.find(p => {
        const judges: PerformanceJudge[] = p.judges
        const judge = judges.find(j => j.judgeId === judgeId)
        if (judge) {
          criteriaName = judge.criteriaName
          judgeName = judge.judgeName
          return true
        }
        return false
      })
      if (!performance) {
        return null
      }
      const criteria = await this.getApplicationContext().judging.getCriteriaByCategoryIdAndName(performance.categoryId, criteriaName)
      if (!criteria) {
        return null
      }
      // 4. return queryParams for UI
      const uiResponse: CurrentQueueUIResponse = {
        path: this.getQueuePath(criteria?.criteriaUiLayout),
        query: {
          slotNumber: performance.slotNumber,
          tournamentId,
          performanceId: performance.id,
          performerId: performance.performerId,
          categoryId: performance.categoryId,
          criteriaId: criteria.id,
          judgeId,
          judgeName,
          criteriaName
        },
        // what the server knows about the interim state of this device (the device resends if it differs)
        live: { rev: this.getApplicationContext().live.getJudgeRev(tournamentId, performance.id, judgeId, criteria.id) }
      }
      return uiResponse
    } catch (error) {
      console.error(error)
      return null
    }
  }

  getQueuePath (layout: string | null) {
    switch (this.tournamentQueueMode) {
      case 'pause':
        return '/judging/nothing'
      case 'reset':
        return '/judging/reset'
      case 'normal':
        return `/judging/${layout || 'nothing'}`
      default:
        return '/judging/nothing'
    }
  }

  async removeTournamentQueueForTournamentDANGER (tournamentId: string): Promise<void> {
    await deleteTournamentQueueForTournamentId(tournamentId)
    this.getApplicationContext().live.clear(tournamentId)
  }

  async disqualifyPerformance (performanceId: string, disqualified: boolean): Promise<(Performance & Id) | null> {
    const performance = await getPerformanceById(performanceId)
    if (!performance) {
      return null
    }
    const updatedPerformance = await updatePerformance({ ...performance, disqualified })
    this.getApplicationContext().calculation.setDisqualified(performanceId, disqualified)
    this.getApplicationContext().live.invalidate(performance.tournamentId)
    return updatedPerformance
  }

  async removePointsForTournamentDANGER (tournamentId: string) {
    const performances = await this.listPerformances(tournamentId)
    for (const performance of performances) {
      await this.removePointsForPerformance(performance.id)
    }
    await this.getApplicationContext().calculation.removeCombinationRanks(tournamentId)
    this.getApplicationContext().live.clear(tournamentId)
  }

  async removePointsForPerformance (performanceId: string) {
    await this.getApplicationContext().calculation.removeCalculation(performanceId)
    await this.getApplicationContext().judging.removeRawPoints(performanceId)
  }
}
