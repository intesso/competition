// Pure functions of the live module (no database, no I/O), see state.test.ts.
import { resolveSubCriteriaAggregation, runCalculationEngine } from '../calculation/engine'
import { median, PACE_BUCKET_MS } from './pace'
import { LiveScreen } from './screens'
import {
  LiveCriteria,
  LiveCriteriaView,
  LiveDisplayConfig,
  LiveDisplayTile,
  LiveDisplayView,
  LiveJudgeInput,
  LiveJudgeState,
  LiveJudgeView,
  LivePerformanceContext,
  LivePerformanceView,
  LiveSentPoint,
  LiveSlotContext,
  LiveSlotView,
  LiveSubCriteriaPoints
} from './interfaces'

export const LIVE_JUDGE_STATES: LiveJudgeState[] = ['open', 'started', 'sent', 'changed', 'error']

export interface LiveDeviceState {
  status: LiveJudgeState
  rev: string
  judgeName: string
  subCriteriaPoints: LiveSubCriteriaPoints
}

// a device polls the queue every 3 seconds: after 3 missed polls it counts as not connected
export const CONNECTED_TIMEOUT_MS = 10000

export function isConnected (lastSeen: number | undefined, now: number) {
  return lastSeen !== undefined && now - lastSeen <= CONNECTED_TIMEOUT_MS
}

export function liveKey (performanceId: string, judgeId: string, criteriaId: string) {
  return `${performanceId}|${judgeId}|${criteriaId}`
}

// What the speaker sees. Green only if a RawPoint is stored (hasSent);
// the device adds what only it knows: inputs that are not submitted (yet).
export function effectiveState (device: LiveJudgeState | undefined, hasSent: boolean): LiveJudgeState {
  if (device === 'error') return 'error'
  // inputs on the device that are not stored: orange if an earlier version is stored, pink if nothing is stored
  // ('sent' without a stored RawPoint happens when points were deleted on the server: the judge has to submit again)
  if (device === 'changed' || device === 'started') return hasSent ? 'changed' : 'started'
  if (device === 'sent') return hasSent ? 'sent' : 'started'
  return hasSent ? 'sent' : 'open'
}

// Takes only the values from the device; names, weights and ranges come from the criteria definition on the server.
// Returns null if the input does not fit the criteria at all.
export function sanitizeSubCriteriaPoints (input: unknown, criteria: LiveCriteria): LiveSubCriteriaPoints | null {
  if (!input || typeof input !== 'object') return null
  const values = input as { [name: string]: { value?: unknown } }
  const result: LiveSubCriteriaPoints = {}
  let known = 0
  for (const [name, definition] of Object.entries(criteria.subCriteriaDefinition || {})) {
    const value = values[name]?.value
    if (typeof value === 'number' && Number.isFinite(value)) {
      known++
      result[name] = { ...definition, value }
    } else {
      // not provided: start value, exactly what the device shows before the first input
      result[name] = { ...definition, value: definition.rangeStart ?? 0 }
    }
  }
  return known > 0 ? result : null
}

export function validateInput (input: LiveJudgeInput): string | null {
  if (!input || typeof input !== 'object') return 'no input'
  if (typeof input.performanceId !== 'string' || !input.performanceId) return 'performanceId missing'
  if (typeof input.judgeId !== 'string' || !input.judgeId) return 'judgeId missing'
  if (typeof input.criteriaId !== 'string' || !input.criteriaId) return 'criteriaId missing'
  if (!LIVE_JUDGE_STATES.includes(input.status)) return 'unknown status'
  if (typeof input.rev !== 'string' || input.rev.length > 64) return 'rev missing'
  return null
}

interface Contribution {
  judgeId: string
  judgeName: string
  criteria: LiveCriteria
  subCriteriaPoints: LiveSubCriteriaPoints
}

// Everything that currently counts for a performance: unsubmitted inputs of the devices win over the stored RawPoints.
export function collectContributions (
  performance: LivePerformanceContext,
  devices: Map<string, LiveDeviceState>,
  sent: Map<string, LiveSentPoint>
): Contribution[] {
  const criteriaById: { [id: string]: LiveCriteria } = {}
  Object.values(performance.criteria).forEach(c => { criteriaById[c.criteriaId] = c })
  const prefix = `${performance.performanceId}|`
  const keys: string[] = []
  // planned judges first (stable order), then everybody else who delivered something for this performance
  for (const judge of performance.judges || []) {
    const criteria = performance.criteria[judge.criteriaName]
    if (criteria) keys.push(liveKey(performance.performanceId, judge.judgeId, criteria.criteriaId))
  }
  for (const key of [...devices.keys(), ...sent.keys()]) {
    if (key.startsWith(prefix) && !keys.includes(key)) keys.push(key)
  }

  const contributions: Contribution[] = []
  for (const key of keys) {
    const [, judgeId, criteriaId] = key.split('|')
    const criteria = criteriaById[criteriaId]
    if (!criteria) continue
    const device = devices.get(key)
    const stored = sent.get(key)
    if (device && device.status !== 'open') {
      contributions.push({ judgeId, judgeName: device.judgeName, criteria, subCriteriaPoints: device.subCriteriaPoints })
    } else if (stored) {
      contributions.push({ judgeId, judgeName: stored.judgeName, criteria, subCriteriaPoints: stored.subCriteriaPoints })
    }
  }
  return contributions
}

export interface LiveCalculation {
  points: number | null
  criteria: { [criteriaName: string]: LiveCriteriaView }
}

// Runs the real calculation engine on the current inputs (same message shape as prepareCalculationMessage).
export function calculateLive (contributions: Contribution[]): LiveCalculation {
  if (contributions.length === 0) return { points: null, criteria: {} }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const judgeCriteria: { [criteriaName: string]: any } = {}
  for (const c of contributions) {
    const name = c.criteria.criteriaName
    judgeCriteria[name] = judgeCriteria[name] ?? {
      criteriaId: c.criteria.criteriaId,
      criteriaName: name,
      criteriaWeight: c.criteria.criteriaWeight,
      // the same building blocks the official calculation gets (prepareCalculationMessage)
      ...(c.criteria.criteriaAggregation ? { criteriaAggregation: c.criteria.criteriaAggregation } : {}),
      ...(typeof c.criteria.criteriaTolerance === 'number' ? { criteriaTolerance: c.criteria.criteriaTolerance } : {}),
      ...(c.criteria.criteriaRounding ? { criteriaRounding: c.criteria.criteriaRounding } : {}),
      judges: []
    }
    judgeCriteria[name].judges.push({ judgeId: c.judgeId, judgeName: c.judgeName, subCriteriaPoints: c.subCriteriaPoints })
  }
  const { status, body } = runCalculationEngine({ judgeCriteria })
  if (status !== 200) return { points: null, criteria: {} }

  const criteria: { [criteriaName: string]: LiveCriteriaView } = {}
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const [name, c] of Object.entries(body.judgeCriteria as { [name: string]: any })) {
    criteria[name] = {
      points: c.calculatedAggregatedCriteriaPoints ?? null,
      raw: c.calculatedAggregatedCriteriaPointsRaw ?? null,
      hint: c.calculatedAggregatedCriteriaStats?.hint ?? null,
      error: c.calculatedAggregatedCriteriaStats?.error ?? null,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      judges: c.judges.map((j: any) => ({ judgeId: j.judgeId, points: j.calculatedCriteriaPoints ?? null }))
    }
  }
  return { points: body.calculatedCategoryPoints ?? null, criteria }
}

export function judgeViews (
  performance: LivePerformanceContext,
  devices: Map<string, LiveDeviceState>,
  sent: Map<string, LiveSentPoint>,
  connected: (judgeId: string) => boolean
): LiveJudgeView[] {
  return (performance.judges || []).map(judge => {
    const criteria = performance.criteria[judge.criteriaName]
    const key = criteria ? liveKey(performance.performanceId, judge.judgeId, criteria.criteriaId) : ''
    const stored = sent.get(key)
    return {
      judgeId: judge.judgeId,
      judgeName: judge.judgeName,
      criteriaName: judge.criteriaName,
      performanceId: performance.performanceId,
      state: effectiveState(devices.get(key)?.status, !!stored),
      sent: stored?.sent ?? null,
      connected: connected(judge.judgeId)
    }
  })
}

export function buildSlotView (
  slot: LiveSlotContext,
  devices: Map<string, LiveDeviceState>,
  sent: Map<string, LiveSentPoint>,
  calculate: (performance: LivePerformanceContext) => LiveCalculation,
  connected: (judgeId: string) => boolean
): LiveSlotView {
  const judges: LiveJudgeView[] = []
  const performances: LivePerformanceView[] = slot.performances.map(performance => {
    const views = judgeViews(performance, devices, sent, connected)
    judges.push(...views)
    const calculation = calculate(performance)
    return {
      performanceId: performance.performanceId,
      performanceName: performance.performanceName,
      locationName: performance.locationName,
      performerName: performance.performerName,
      performerNumber: performance.performerNumber,
      clubName: performance.clubName,
      categoryName: performance.categoryName,
      judgingRuleId: performance.judgingRuleId,
      durationSeconds: performance.durationSeconds,
      sectionSeconds: performance.sectionSeconds,
      soundFile: performance.soundFile,
      soundStartSeconds: performance.soundStartSeconds,
      disqualified: performance.disqualified,
      speed: performance.speed,
      complete: views.length > 0 && views.every(v => v.state === 'sent'),
      points: calculation.points,
      criteria: calculation.criteria
    }
  })
  return {
    tournamentId: slot.tournamentId,
    slotNumber: slot.slotNumber,
    run: null,
    sound: { desks: 0, playback: null, command: null },
    celebration: null,
    celebrated: [],
    judges,
    performances
  }
}

// ---------- public displays ----------

// What one judge has counted: the values that add points (deductions like a false start do not change the tempo),
// combined as the definition says (added up, or the best try).
export function countedValue (subCriteriaPoints: LiveSubCriteriaPoints): number {
  let count = 0
  for (const sub of Object.values(subCriteriaPoints || {})) {
    const value = Number(sub.value)
    if (!(parseFloat(sub.subCriteriaWeight) > 0) || !Number.isFinite(value)) continue
    count = resolveSubCriteriaAggregation(sub) === 'max' ? Math.max(count, value) : count + value
  }
  return count
}

// Middle count of the judges for the tempo curve (counted criteria only).
export function medianCount (contributions: Contribution[]): number {
  return median(contributions.filter(c => c.criteria.counted).map(c => countedValue(c.subCriteriaPoints)))
}

// The one number the audience sees for a performance, depending on the screen.
function displayScore (performance: LivePerformanceView, screen: LiveScreen): Pick<LiveDisplayTile, 'score' | 'status'> {
  const criteria = Object.values(performance.criteria)
  if (screen === 'total') {
    // points from a part of the judges say nothing: the score appears when everybody has submitted
    if (performance.complete) return { score: performance.points, status: 'result' }
    return { score: null, status: criteria.length > 0 ? 'live' : 'waiting' }
  }
  if (screen !== 'speed' || criteria.length === 0) return { score: null, status: 'waiting' }
  const failed = criteria.some(c => c.hint === 'error')
  if (!failed) return { score: performance.points, status: performance.complete ? 'result' : 'live' }
  // the counts are too far apart for the rule
  if (performance.complete) return { score: null, status: 'review' }
  // during the run (a judge is behind for a moment): show the middle count instead of nothing
  const points = criteria.flatMap(c => c.judges.map(j => j.points)).filter((p): p is number => typeof p === 'number')
  return { score: Math.ceil(median(points)), status: 'live' }
}

export function normalizeDisplays (input: unknown): LiveDisplayConfig[] {
  if (!Array.isArray(input)) throw new Error('displays must be a list')
  const keys = new Set<string>()
  return input.map((d, i) => {
    const displayKey = String(d?.displayKey ?? '').trim()
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(displayKey)) throw new Error(`display ${i + 1}: the key may only contain letters, digits, - and _`)
    if (displayKey === 'all') throw new Error('"all" is reserved for the display with all fields')
    if (keys.has(displayKey)) throw new Error(`display key ${displayKey} is used twice`)
    keys.add(displayKey)
    const locations = Array.isArray(d?.locations) ? [...new Set(d.locations.map((l: unknown) => String(l)))] as string[] : []
    return { displayKey, displayName: String(d?.displayName ?? '').trim() || `Anzeige ${displayKey}`, locations }
  })
}

// screenOf: the screen set up for the judging rule of a performance (resolveScreen in screens.ts)
export function buildDisplayView (
  slot: LiveSlotView,
  pace: { [performanceId: string]: number[] },
  displays: LiveDisplayConfig[],
  displayKey: string,
  screenOf: (performance: LivePerformanceView) => LiveScreen
): LiveDisplayView {
  const display = displays.find(d => d.displayKey === displayKey)

  // score, place and share over the whole slot, so two displays with four fields each agree on who leads
  const scored = slot.performances
    .map(p => ({ p, screen: screenOf(p) }))
    // judging rules without a screen do not appear at all
    .filter(s => s.screen !== 'none')
    .map(s => ({ ...s, ...displayScore(s.p, s.screen) }))
  const ranked = scored.filter(s => s.screen === 'speed' && typeof s.score === 'number' && s.score > 0).sort((a, b) => (b.score as number) - (a.score as number))
  const best = ranked.length ? (ranked[0].score as number) : 0
  const rankById: { [performanceId: string]: number } = {}
  ranked.forEach((s, i) => {
    rankById[s.p.performanceId] = i > 0 && ranked[i - 1].score === s.score ? rankById[ranked[i - 1].p.performanceId] : i + 1
  })

  const shown = display
    ? display.locations
      .map(location => scored.filter(s => s.p.locationName === location))
      .flat()
    : scored

  const tiles: LiveDisplayTile[] = shown.map(({ p, screen, score, status }) => ({
    performanceId: p.performanceId,
    locationName: p.locationName,
    performerName: p.performerName,
    performerNumber: p.performerNumber,
    clubName: p.clubName,
    categoryName: p.categoryName,
    screen,
    score,
    status,
    rank: rankById[p.performanceId] ?? null,
    share: screen === 'speed' && best > 0 && typeof score === 'number' ? Math.max(0, Math.min(1, score / best)) : 0,
    pace: screen === 'speed' ? (pace[p.performanceId] ?? []) : []
  }))

  return {
    tournamentId: slot.tournamentId,
    slotNumber: slot.slotNumber,
    displayKey,
    displayName: display?.displayName ?? 'Alle Felder',
    configured: !!display,
    paceBucketSeconds: PACE_BUCKET_MS / 1000,
    run: slot.run,
    celebration: null,
    tiles
  }
}
