import { IGetApplicationContext } from '../../applicationContext'
import { resolveCriteriaRules } from '../calculation/engine'
import { criteriaRuleFields } from '../calculation/rules'
import { PerformanceJudge } from '../tournament/interfaces'
// read-only access to the queue and the performances of a slot (same functions the tournament service uses)
import { findPerformances, getTournamentQueueByTournamentId } from '../tournament/repository'
import { findLiveDisplays, findLiveScreens, replaceLiveDisplays, replaceLiveScreens } from './displayRepository'
import {
  ILiveContext,
  LiveCelebration,
  LiveCriteria,
  LiveDisplayConfig,
  LiveDisplayView,
  LiveJudgeInput,
  LivePerformanceContext,
  LiveRun,
  LiveScreenSetting,
  LiveSentPoint,
  LiveSlotContext,
  LiveSlotView,
  LiveSubCriteriaPoints
} from './interfaces'
import { PaceTracker } from './pace'
import { allowedScreens, defaultScreen, LIVE_SCREENS, resolveScreen } from './screens'
import { SoundState } from './sound'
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
// how long a record stays on the public displays
const CELEBRATION_MS = 15000
// a made up record to try out the displays
export const DEMO_RECORD_KEY = 'demo'
const DEMO_CELEBRATION = {
  recordLabel: 'Rekord',
  recordName: 'Single Rope 4 x 30s Speed Relay',
  recordGroup: 'Test',
  value: 296,
  unit: 'Sprünge',
  improvement: 7,
  performerName: 'Test-Team',
  clubName: 'Test-Verein',
  locationName: '',
  previousValue: 289,
  previousHolder: 'Bisheriges Team',
  previousEvent: 'Test'
}

// times and sound track of a category (columns added with 0007, absent on a database that was not updated)
function categoryTimes (category: unknown) {
  const c = (category || {}) as { durationSeconds?: number | null, sectionSeconds?: number | null, soundFile?: string | null, soundStartSeconds?: number | null }
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  return {
    durationSeconds: number(c.durationSeconds),
    sectionSeconds: number(c.sectionSeconds),
    soundFile: c.soundFile || null,
    soundStartSeconds: number(c.soundStartSeconds)
  }
}

// counted: the judges of this criteria are combined with the bandwidth rule (what the definition says, else by name)
function isCounted (criteria: unknown) {
  return resolveCriteriaRules(criteria).aggregation === 'bandwidth'
}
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
  private runs = new Map<string, LiveRun>() // tournamentId|slotNumber -> timed run
  private celebrations = new Map<string, LiveCelebration>() // tournamentId -> record on the displays
  private celebrated = new Map<string, Set<string>>() // tournamentId -> keys of the records that were shown
  private sound = new SoundState()
  private screens = new Map<string, Promise<{ [judgingRuleId: string]: string }>>() // tournamentId -> screen per judging rule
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

  // The queue dashboard plays the sound track of the slot and tells where the track is right now.
  // From that and the position of the start beep in the track (Category.soundStartSeconds) follows when the run starts.
  async startRun (tournamentId: string, trackPositionSeconds: number): Promise<LiveRun | null> {
    const now = Date.now()
    const position = Number(trackPositionSeconds)
    if (!Number.isFinite(position) || position < 0) throw new Error('trackPositionSeconds must be a number')
    const { slot } = await this.loadSlot(tournamentId)
    const timed = slot.performances.find(p => p.soundStartSeconds !== null)
    if (!timed || timed.soundStartSeconds === null) return null
    const startAt = Math.round(now - position * 1000 + timed.soundStartSeconds * 1000)
    const run: LiveRun = {
      startAt,
      endAt: timed.durationSeconds !== null ? Math.round(startAt + timed.durationSeconds * 1000) : null,
      sectionSeconds: timed.sectionSeconds
    }
    const key = this.runKey(tournamentId, slot.slotNumber)
    this.runs.set(key, run)
    this.pace.start(key, run.startAt, run.endAt)
    this.scheduleBroadcast(tournamentId)
    return run
  }

  // A new record goes to all public displays of the tournament. The record is looked up on the server,
  // so only real new records of this tournament can be shown.
  async celebrate (tournamentId: string, recordKey: string): Promise<LiveCelebration | null> {
    const now = Date.now()
    if (recordKey === DEMO_RECORD_KEY) {
      // to check beamers and sound before the competition
      return this.showCelebration(tournamentId, { ...DEMO_CELEBRATION, id: `${DEMO_RECORD_KEY}|${now}`, until: now + CELEBRATION_MS })
    }
    const records = await this.getApplicationContext().records.listNewRecords(tournamentId)
    const record = records.find(r => r.key === recordKey)
    if (!record) return null
    const shown = this.celebrated.get(tournamentId) ?? new Set<string>()
    shown.add(record.key)
    this.celebrated.set(tournamentId, shown)
    return this.showCelebration(tournamentId, {
      id: `${record.key}|${now}`,
      until: now + CELEBRATION_MS,
      recordLabel: record.recordLabel,
      recordName: record.recordName,
      recordGroup: record.recordGroup,
      value: record.value,
      unit: record.recordUnit,
      improvement: record.improvement,
      performerName: record.performerName,
      clubName: record.clubName,
      locationName: record.locationName,
      previousValue: record.previous.value,
      previousHolder: [record.previous.teamName, record.previous.clubName ? `(${record.previous.clubName})` : ''].filter(Boolean).join(' '),
      previousEvent: record.previous.eventName
    })
  }

  private showCelebration (tournamentId: string, celebration: LiveCelebration) {
    this.celebrations.set(tournamentId, celebration)
    this.scheduleBroadcast(tournamentId)
    // take it off the displays again
    setTimeout(() => {
      if (this.celebrations.get(tournamentId)?.id === celebration.id) this.stopCelebration(tournamentId)
    }, CELEBRATION_MS + 200)
    return celebration
  }

  stopCelebration (tournamentId: string) {
    if (this.celebrations.delete(tournamentId)) this.scheduleBroadcast(tournamentId)
  }

  // ---------- sound ----------

  reportPlayback (tournamentId: string, device: string, playback: unknown) {
    const accepted = this.sound.report(tournamentId, device, playback, Date.now())
    if (accepted) this.scheduleBroadcast(tournamentId)
    return accepted
  }

  soundCommand (tournamentId: string, input: unknown) {
    const command = this.sound.command(tournamentId, input, Date.now())
    if (command) this.scheduleBroadcast(tournamentId)
    return { command, desks: this.sound.desks(tournamentId) }
  }

  async stopRun (tournamentId: string) {
    const { slot } = await this.loadSlot(tournamentId)
    const key = this.runKey(tournamentId, slot.slotNumber)
    const stopped = this.runs.delete(key)
    this.pace.stop(key)
    this.scheduleBroadcast(tournamentId)
    return stopped
  }

  // plan, RawPoints or disqualification changed outside of the live path: read the slot again
  resetDefinitions () {
    this.criteriaById.clear()
    this.screens.clear()
    this.invalidate()
  }

  invalidate (tournamentId?: string) {
    const ids = tournamentId ? [tournamentId] : [...this.slots.keys()]
    for (const id of ids) {
      this.slots.delete(id)
      this.scheduleBroadcast(id)
    }
    this.calculations.clear()
  }

  // the whole database was replaced (a snapshot was restored): forget everything that was read from it
  resetAll () {
    const ids = new Set([...this.devices.keys(), ...this.slots.keys(), ...this.displays.keys(), ...this.celebrations.keys(), ...this.celebrated.keys(), ...this.subscribers.keys()])
    this.displays.clear()
    this.celebrations.clear()
    this.resetDefinitions()
    for (const id of ids) this.clear(id)
  }

  // all points of a tournament were deleted: forget the interim states too
  // (devices that still hold inputs report them again with their next queue poll)
  clear (tournamentId: string) {
    this.devices.delete(tournamentId)
    this.celebrated.delete(tournamentId)
    this.sound.clear(tournamentId)
    this.pace.clear(`${tournamentId}|`)
    for (const key of [...this.runs.keys()]) {
      if (key.startsWith(`${tournamentId}|`)) this.runs.delete(key)
    }
    this.invalidate(tournamentId)
  }

  // ---------- dashboard / display ----------

  async getSlotView (tournamentId: string): Promise<LiveSlotView | null> {
    if (!tournamentId) return null
    const { slot, sent } = await this.loadSlot(tournamentId)
    const devices = this.getDevices(tournamentId)
    const lastSeen = this.lastSeen.get(tournamentId)
    const now = Date.now()
    const view = buildSlotView(slot, devices, sent, (performance) => {
      let calculation = this.calculations.get(performance.performanceId)
      if (!calculation) {
        calculation = calculateLive(collectContributions(performance, devices, sent))
        this.calculations.set(performance.performanceId, calculation)
      }
      return calculation
    }, (judgeId) => isConnected(lastSeen?.get(judgeId), now))
    view.run = this.runs.get(this.runKey(tournamentId, slot.slotNumber)) ?? null
    view.sound = this.sound.view(tournamentId, now)
    const celebration = this.celebrations.get(tournamentId)
    view.celebration = celebration && celebration.until > now ? celebration : null
    view.celebrated = [...(this.celebrated.get(tournamentId) ?? [])]
    return view
  }

  subscribe (tournamentId: string, listener: (view: LiveSlotView) => void, client?: { device: string, desk: boolean }) {
    const unsubscribe = this.addSubscriber(tournamentId, { build: () => this.getSlotView(tournamentId), send: listener })
    if (!client || !client.device) return unsubscribe
    // the others see a sound desk come and go
    const disconnect = this.sound.connect(tournamentId, client.device, client.desk)
    this.scheduleBroadcast(tournamentId)
    return () => {
      unsubscribe()
      disconnect()
      this.scheduleBroadcast(tournamentId)
    }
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

  // which screen the displays show for each judging rule that occurs in the tournament
  async listScreens (tournamentId: string): Promise<LiveScreenSetting[]> {
    const ctx = this.getApplicationContext()
    const configured = await this.getScreens(tournamentId)
    const categoryIds = await ctx.tournament.listTournamentCategories(tournamentId)
    const settings = new Map<string, LiveScreenSetting>()
    for (const categoryId of categoryIds) {
      const category = await ctx.judging.getCategory(categoryId)
      if (!category || settings.has(category.judgingRuleId)) continue
      const rule = await ctx.judging.getJudgingRule(category.judgingRuleId)
      const criteria = await ctx.judging.listCriteriaByCategoryId(categoryId)
      const speed = (criteria || []).some(isCounted)
      settings.set(category.judgingRuleId, {
        judgingRuleId: category.judgingRuleId,
        judgingRuleName: rule?.judgingRuleName || '',
        judgingRuleDescription: rule?.judgingRuleDescription || rule?.judgingRuleName || '',
        screen: resolveScreen(configured[category.judgingRuleId], speed),
        defaultScreen: defaultScreen(speed),
        options: allowedScreens(speed).map(({ key, label, description }) => ({ key, label, description }))
      })
    }
    return [...settings.values()].sort((a, b) => a.judgingRuleDescription.localeCompare(b.judgingRuleDescription))
  }

  async saveScreens (tournamentId: string, screens: { [judgingRuleId: string]: string }) {
    if (!screens || typeof screens !== 'object' || Array.isArray(screens)) throw new Error('screens must be an object: judgingRuleId -> screen')
    for (const screen of Object.values(screens)) {
      if (!LIVE_SCREENS.some(s => s.key === screen)) throw new Error(`unknown screen: ${screen}`)
    }
    const saved = await replaceLiveScreens(tournamentId, screens)
    this.screens.set(tournamentId, Promise.resolve(saved))
    this.scheduleBroadcast(tournamentId)
    return await this.listScreens(tournamentId)
  }

  // what the audience sees on one display: the fields set up for it, with the screen of their judging rule
  async getDisplayView (tournamentId: string, displayKey: string): Promise<LiveDisplayView | null> {
    const slot = await this.getSlotView(tournamentId)
    if (!slot) return null
    const displays = await this.listDisplays(tournamentId)
    const screens = await this.getScreens(tournamentId)
    const pace = this.pace.series(this.runKey(tournamentId, slot.slotNumber), slot.performances.map(p => p.performanceId))
    const view = buildDisplayView(slot, pace, displays, displayKey, (p) => resolveScreen(screens[p.judgingRuleId], p.speed))
    const celebration = this.celebrations.get(tournamentId)
    view.celebration = celebration && celebration.until > Date.now() ? celebration : null
    return view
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

  private getScreens (tournamentId: string) {
    let screens = this.screens.get(tournamentId)
    if (!screens) {
      screens = findLiveScreens(tournamentId)
      this.screens.set(tournamentId, screens)
      screens.catch(() => { if (this.screens.get(tournamentId) === screens) this.screens.delete(tournamentId) })
    }
    return screens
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
      subCriteriaDefinition: criteria.subCriteriaDefinition || {},
      ...criteriaRuleFields(criteria),
      counted: isCounted(criteria)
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
        judgingRuleId: category?.judgingRuleId || '',
        ...categoryTimes(category),
        disqualified: p.disqualified === true,
        speed: Object.values(criteria).some(c => c.counted),
        judges: (p.judges || []) as PerformanceJudge[],
        criteria
      })
    }
    performances.sort((a, b) => a.locationName.localeCompare(b.locationName, undefined, { numeric: true }))
    return { slot: { tournamentId, slotNumber, performances }, sent }
  }
}
