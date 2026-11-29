import { IGetApplicationContext } from '../../applicationContext'
import { PerformanceJudge } from '../tournament/interfaces'
// read-only access to the queue and the performances of a slot (same functions the tournament service uses)
import { findPerformances, getTournamentQueueByTournamentId } from '../tournament/repository'
import { findLiveDisplays, replaceLiveDisplays } from './displayRepository'
import {
  ILiveContext,
  LiveCriteria,
  LiveDisplayConfig,
  LiveDisplayView,
  LiveJudgeInput,
  LivePerformanceContext,
  LiveSentPoint,
  LiveSlotContext,
  LiveSlotView,
  LiveSubCriteriaPoints
} from './interfaces'
import { PaceTracker } from './pace'
import {
  buildDisplayView,
  buildSlotView,
  calculateLive,
  isConnected,
  collectContributions,
  LiveCalculation,
  LiveDeviceState,
  liveKey,
  medianCount,
  normalizeDisplays,
  sanitizeSubCriteriaPoints,
  validateInput
} from './state'

interface LoadedSlot {
  slot: LiveSlotContext
  // stored RawPoints of the performances in the slot (the truth for "sent")
  sent: Map<string, LiveSentPoint>
}

// somebody who gets a view pushed whenever it changes (queue dashboard, public display)
interface Subscriber {
  build: () => Promise<unknown>
  send: (view: never) => void
  last?: string
}

const BROADCAST_DELAY_MS = 100
// devices that stop asking for the queue do not send anything: look regularly whether somebody dropped out
const CONNECTION_CHECK_MS = 2000

// Interim states of the judge devices, kept in memory only. Nothing here writes to the database:
// the RawPoint (submit) stays the only stored value, the devices keep their own copy in localStorage.
export class LiveService implements ILiveContext {
  getApplicationContext
  private devices = new Map<string, Map<string, LiveDeviceState>>() // tournamentId -> key -> state
  private slots = new Map<string, Promise<LoadedSlot>>() // tournamentId -> current slot
  private calculations = new Map<string, LiveCalculation>() // performanceId -> preview
  private criteriaById = new Map<string, LiveCriteria>()
  private subscribers = new Map<string, Set<Subscriber>>() // tournamentId -> subscribers
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private pace = new PaceTracker()
  private displays = new Map<string, Promise<LiveDisplayConfig[]>>() // tournamentId -> display setup
  private lastSeen = new Map<string, Map<string, number>>() // tournamentId -> judgeId -> time
  private connectionCheck: ReturnType<typeof setInterval> | undefined

  constructor (getApplicationContext: IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  // ---------- judge device -> server ----------

  async setJudgeState (tournamentId: string, input: LiveJudgeInput) {
    const error = validateInput(input)
    if (error) return { ok: false, error }
    const criteria = await this.getCriteria(input.criteriaId)
    if (!criteria) return { ok: false, error: 'unknown criteria' }
    const subCriteriaPoints = sanitizeSubCriteriaPoints(input.subCriteriaPoints, criteria)
    if (!subCriteriaPoints) return { ok: false, error: 'no values for this criteria' }

    this.getDevices(tournamentId).set(liveKey(input.performanceId, input.judgeId, input.criteriaId), {
      status: input.status,
      rev: input.rev,
      judgeName: typeof input.judgeName === 'string' ? input.judgeName : '',
      subCriteriaPoints
    })
    this.calculations.delete(input.performanceId)
    this.seen(tournamentId, input.judgeId)
    this.trackPace(tournamentId, input.performanceId)
    this.scheduleBroadcast(tournamentId)
    return { ok: true, rev: input.rev }
  }

  seen (tournamentId: string, judgeId: string) {
    let judges = this.lastSeen.get(tournamentId)
    if (!judges) {
      judges = new Map()
      this.lastSeen.set(tournamentId, judges)
    }
    const wasConnected = isConnected(judges.get(judgeId), Date.now())
    judges.set(judgeId, Date.now())
    if (!wasConnected) this.scheduleBroadcast(tournamentId)
  }

  getJudgeRev (tournamentId: string, performanceId: string, judgeId: string, criteriaId: string) {
    return this.devices.get(tournamentId)?.get(liveKey(performanceId, judgeId, criteriaId))?.rev ?? null
  }

  // ---------- server internal notifications ----------

  // a RawPoint was stored (submit)
  onRawPoint (rp: Parameters<ILiveContext['onRawPoint']>[0]) {
    const loading = this.slots.get(rp.tournamentId)
    if (!loading) return // nothing loaded: the next view reads the RawPoints from the database
    loading.then(({ sent }) => {
      sent.set(liveKey(rp.performanceId, rp.judgeId, rp.criteriaId), {
        criteriaId: rp.criteriaId,
        judgeName: rp.judgeName,
        subCriteriaPoints: (rp.subCriteriaPoints || {}) as LiveSubCriteriaPoints,
        sent: rp.timestamp?.toString() || 'true'
      })
      this.calculations.delete(rp.performanceId)
      this.trackPace(rp.tournamentId, rp.performanceId)
      this.scheduleBroadcast(rp.tournamentId)
    }).catch(() => undefined)
  }

  onQueueChanged (tournamentId: string) {
    this.invalidate(tournamentId)
  }

  // plan, RawPoints or disqualification changed outside of the live path: read the slot again
  invalidate (tournamentId?: string) {
    const ids = tournamentId ? [tournamentId] : [...this.slots.keys()]
    for (const id of ids) {
      this.slots.delete(id)
      this.scheduleBroadcast(id)
    }
    this.calculations.clear()
  }

  // all points of a tournament were deleted: forget the interim states too
  // (devices that still hold inputs report them again with their next queue poll)
  clear (tournamentId: string) {
    this.devices.delete(tournamentId)
    this.pace.clear(`${tournamentId}|`)
    this.invalidate(tournamentId)
  }

  // ---------- dashboard / display ----------

  async getSlotView (tournamentId: string): Promise<LiveSlotView | null> {
    if (!tournamentId) return null
    const { slot, sent } = await this.loadSlot(tournamentId)
    const devices = this.getDevices(tournamentId)
    const lastSeen = this.lastSeen.get(tournamentId)
    const now = Date.now()
    return buildSlotView(slot, devices, sent, (performance) => {
      let calculation = this.calculations.get(performance.performanceId)
      if (!calculation) {
        calculation = calculateLive(collectContributions(performance, devices, sent))
        this.calculations.set(performance.performanceId, calculation)
      }
      return calculation
    }, (judgeId) => isConnected(lastSeen?.get(judgeId), now))
  }

  subscribe (tournamentId: string, listener: (view: LiveSlotView) => void) {
    return this.addSubscriber(tournamentId, { build: () => this.getSlotView(tournamentId), send: listener })
  }

  // ---------- public displays ----------

  listDisplays (tournamentId: string): Promise<LiveDisplayConfig[]> {
    let displays = this.displays.get(tournamentId)
    if (!displays) {
      displays = findLiveDisplays(tournamentId)
      this.displays.set(tournamentId, displays)
      displays.catch(() => { if (this.displays.get(tournamentId) === displays) this.displays.delete(tournamentId) })
    }
    return displays
  }

  async saveDisplays (tournamentId: string, displays: LiveDisplayConfig[]) {
    const saved = await replaceLiveDisplays(tournamentId, normalizeDisplays(displays))
    this.displays.set(tournamentId, Promise.resolve(saved))
    this.scheduleBroadcast(tournamentId)
    return saved
  }

  // what the audience sees on one display: the fields set up for it, combined scores only
  async getDisplayView (tournamentId: string, displayKey: string): Promise<LiveDisplayView | null> {
    const slot = await this.getSlotView(tournamentId)
    if (!slot) return null
    const displays = await this.listDisplays(tournamentId)
    const pace = this.pace.series(this.runKey(tournamentId, slot.slotNumber), slot.performances.map(p => p.performanceId))
    return buildDisplayView(slot, pace, displays, displayKey)
  }

  subscribeDisplay (tournamentId: string, displayKey: string, listener: (view: LiveDisplayView) => void) {
    return this.addSubscriber(tournamentId, { build: () => this.getDisplayView(tournamentId, displayKey), send: listener })
  }

  // ---------- internals ----------

  private getDevices (tournamentId: string) {
    let devices = this.devices.get(tournamentId)
    if (!devices) {
      devices = new Map()
      this.devices.set(tournamentId, devices)
    }
    return devices
  }

  private addSubscriber (tournamentId: string, subscriber: Subscriber) {
    const set = this.subscribers.get(tournamentId) ?? new Set<Subscriber>()
    set.add(subscriber)
    this.subscribers.set(tournamentId, set)
    if (!this.connectionCheck) {
      this.connectionCheck = setInterval(() => {
        for (const id of this.subscribers.keys()) this.scheduleBroadcast(id)
      }, CONNECTION_CHECK_MS)
    }
    return () => {
      set.delete(subscriber)
      if (set.size === 0) this.subscribers.delete(tournamentId)
      if (this.subscribers.size === 0 && this.connectionCheck) {
        clearInterval(this.connectionCheck)
        this.connectionCheck = undefined
      }
    }
  }

  private runKey (tournamentId: string, slotNumber: number | null) {
    return `${tournamentId}|${slotNumber}`
  }

  // remember how far a speed performance has got, for the tempo curve of the public display
  private trackPace (tournamentId: string, performanceId: string) {
    const now = Date.now()
    this.loadSlot(tournamentId).then(({ slot, sent }) => {
      const performance = slot.performances.find(p => p.performanceId === performanceId)
      // not in the current slot (a device that is still on the previous one) or not a speed discipline
      if (!performance || !performance.speed) return
      const count = medianCount(collectContributions(performance, this.getDevices(tournamentId), sent))
      this.pace.record(this.runKey(tournamentId, slot.slotNumber), performanceId, count, now)
    }).catch(() => undefined)
  }

  private scheduleBroadcast (tournamentId: string) {
    if (!this.subscribers.has(tournamentId) || this.timers.has(tournamentId)) return
    this.timers.set(tournamentId, setTimeout(() => {
      this.timers.delete(tournamentId)
      this.broadcast(tournamentId).catch((error) => console.error('live broadcast', error))
    }, BROADCAST_DELAY_MS))
  }

  private async broadcast (tournamentId: string) {
    const subscribers = this.subscribers.get(tournamentId)
    if (!subscribers) return
    for (const subscriber of [...subscribers]) {
      const view = await subscriber.build()
      if (!view) continue
      // everybody only gets what changed for them
      const serialized = JSON.stringify(view)
      if (subscriber.last === serialized) continue
      subscriber.last = serialized
      subscriber.send(view as never)
    }
  }

  private async getCriteria (criteriaId: string): Promise<LiveCriteria | null> {
    const cached = this.criteriaById.get(criteriaId)
    if (cached) return cached
    // master data, read once
    try {
      const criteria = await this.getApplicationContext().judging.getCriteria(criteriaId)
      return criteria ? this.rememberCriteria(criteria) : null
    } catch (error) {
      // e.g. not a valid id
      return null
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private rememberCriteria (criteria: { id: string, criteriaName: string, criteriaWeight: number, subCriteriaDefinition: any }) {
    const live: LiveCriteria = {
      criteriaId: criteria.id,
      criteriaName: criteria.criteriaName,
      criteriaWeight: criteria.criteriaWeight,
      subCriteriaDefinition: criteria.subCriteriaDefinition || {}
    }
    this.criteriaById.set(live.criteriaId, live)
    return live
  }

  private loadSlot (tournamentId: string): Promise<LoadedSlot> {
    let loading = this.slots.get(tournamentId)
    if (!loading) {
      loading = this.readSlot(tournamentId)
      this.slots.set(tournamentId, loading)
      // do not keep a failed load
      loading.catch(() => { if (this.slots.get(tournamentId) === loading) this.slots.delete(tournamentId) })
    }
    return loading
  }

  // the only place of the live module that reads the database: once per slot (and after invalidate)
  private async readSlot (tournamentId: string): Promise<LoadedSlot> {
    const ctx = this.getApplicationContext()
    const queue = await getTournamentQueueByTournamentId(tournamentId)
    const slotNumber = queue?.slotNumber ?? null
    const sent = new Map<string, LiveSentPoint>()
    const performances: LivePerformanceContext[] = []
    const rows = slotNumber === null ? [] : await findPerformances({ tournamentId, slotNumber })

    for (const p of rows) {
      const [category, location, performer, club, criteriaList, rawPoints] = await Promise.all([
        ctx.judging.getCategory(p.categoryId),
        ctx.tournament.getLocation(p.locationId),
        ctx.tournament.getPerformer(p.performerId),
        ctx.people.getClubById(p.clubId),
        ctx.judging.listCriteriaByCategoryId(p.categoryId),
        ctx.judging.listRawPoints(p.id)
      ])
      const criteria: { [criteriaName: string]: LiveCriteria } = {}
      for (const c of criteriaList || []) criteria[c.criteriaName] = this.rememberCriteria(c)
      for (const rp of rawPoints) {
        sent.set(liveKey(p.id, rp.judgeId, rp.criteriaId), {
          criteriaId: rp.criteriaId,
          judgeName: rp.judgeName,
          subCriteriaPoints: (rp.subCriteriaPoints || {}) as LiveSubCriteriaPoints,
          sent: rp.timestamp?.toString() || 'true'
        })
      }
      performances.push({
        performanceId: p.id,
        performanceName: p.performanceName,
        locationName: location?.locationName || '',
        performerName: performer?.performerName || '',
        performerNumber: performer?.performerNumber ?? null,
        clubName: club?.clubName || '',
        categoryName: category?.categoryName || '',
        disqualified: p.disqualified === true,
        speed: !!(criteria.speed || criteria.tripleUnders),
        judges: (p.judges || []) as PerformanceJudge[],
        criteria
      })
    }
    performances.sort((a, b) => a.locationName.localeCompare(b.locationName, undefined, { numeric: true }))
    return { slot: { tournamentId, slotNumber, performances }, sent }
  }
}
