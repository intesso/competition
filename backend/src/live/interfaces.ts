import { PerformanceJudge } from '../tournament/interfaces'
import { LiveScreen } from './screens'
import { LiveSoundCommand, LiveSoundView } from './sound'

// What a judge device shows for the judgement on its screen:
//   open     nothing entered yet
//   started  at least one input, not submitted yet
//   sent     submitted (RawPoint stored)
//   changed  submitted, then changed again without submitting
//   error    the submit failed
export type LiveJudgeState = 'open' | 'started' | 'sent' | 'changed' | 'error'

export interface LiveSubCriteriaValue {
  subCriteriaName: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  subCriteriaWeight?: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  value: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any
}

export interface LiveSubCriteriaPoints {
  [subCriteriaName: string]: LiveSubCriteriaValue
}

// Interim state sent by a judge device (never single taps, always the whole current judgement).
export interface LiveJudgeInput {
  performanceId: string
  judgeId: string
  judgeName?: string
  criteriaId: string
  status: LiveJudgeState
  // revision of the state on the device, echoed in the queue poll so the device can resend after a server restart
  rev: string
  subCriteriaPoints: LiveSubCriteriaPoints
}

export interface LiveCriteria {
  criteriaId: string
  criteriaName: string
  criteriaWeight: number
  subCriteriaDefinition: LiveSubCriteriaPoints
  // calculation building blocks of the definition, passed on to the engine (absent: decided by the name)
  criteriaAggregation?: string
  criteriaTolerance?: number
  criteriaRounding?: string
  // several judges count the same thing and are combined with the bandwidth rule
  counted: boolean
}

// One performance of the current slot, with everything the live calculation needs (loaded once per slot).
export interface LivePerformanceContext {
  performanceId: string
  performanceName: string
  locationName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  categoryName: string
  // the judging rule of the category decides which screen the public display shows
  judgingRuleId: string
  // times and sound track of the category (Category.csv)
  durationSeconds: number | null
  sectionSeconds: number | null
  soundFile: string | null
  soundStartSeconds: number | null
  disqualified: boolean
  // counted discipline: a criteria whose judges are combined with the bandwidth rule (speed, triple under)
  speed: boolean
  judges: PerformanceJudge[]
  criteria: { [criteriaName: string]: LiveCriteria }
}

export interface LiveSlotContext {
  tournamentId: string
  slotNumber: number | null
  performances: LivePerformanceContext[]
}

export interface LiveSentPoint {
  criteriaId: string
  judgeName: string
  subCriteriaPoints: LiveSubCriteriaPoints
  sent: string
}

// --- view pushed to the queue dashboard and the live display ---

export interface LiveJudgeView extends PerformanceJudge {
  performanceId: string
  state: LiveJudgeState
  sent: string | null
  // the device has asked for the queue (or reported a state) within the last seconds
  connected: boolean
}

export interface LiveCriteriaView {
  points: number | null
  raw: number | null
  hint: string | null
  error: string | null
  judges: { judgeId: string, points: number | null }[]
}

export interface LivePerformanceView {
  performanceId: string
  performanceName: string
  locationName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  categoryName: string
  judgingRuleId: string
  durationSeconds: number | null
  sectionSeconds: number | null
  soundFile: string | null
  soundStartSeconds: number | null
  disqualified: boolean
  speed: boolean
  // all planned judges have submitted and nobody is changing anything
  complete: boolean
  // preview of the category points from the current (partly unsubmitted) inputs; the official value is the CategoryPoint
  points: number | null
  criteria: { [criteriaName: string]: LiveCriteriaView }
}

// A timed run of the current slot, started with its sound track on the queue dashboard (server time, ms).
export interface LiveRun {
  // the start beep
  startAt: number
  // the end beep; null: the discipline has no fixed time
  endAt: number | null
  // relays: time per skipper
  sectionSeconds: number | null
}

export interface LiveSlotView {
  tournamentId: string
  slotNumber: number | null
  run: LiveRun | null
  // who plays the sound and what is playing (see sound.ts)
  sound: LiveSoundView
  // the record on the public displays right now, and the keys of the records that were shown since the server started
  celebration: LiveCelebration | null
  celebrated: string[]
  judges: LiveJudgeView[]
  performances: LivePerformanceView[]
}

// --- public displays (beamer, audience) ---

// one beamer and the fields (locations) it shows, in display order
export interface LiveDisplayConfig {
  displayKey: string
  displayName: string
  locations: string[]
}

// what is set up for one judging rule of a tournament, with the screens that can be chosen for it
export interface LiveScreenSetting {
  judgingRuleId: string
  judgingRuleName: string
  judgingRuleDescription: string
  screen: LiveScreen
  defaultScreen: LiveScreen
  options: { key: LiveScreen, label: string, description: string }[]
}

//   waiting  nothing entered yet
//   live     the judges are entering (speed: score from the current inputs)
//   result   every judge has submitted
//   review   every judge has submitted, but the counts are too far apart (the judges have to sort it out)
export type LiveDisplayStatus = 'waiting' | 'live' | 'result' | 'review'

// What the audience sees for one field. On purpose without anything about single judges.
export interface LiveDisplayTile {
  performanceId: string
  locationName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  categoryName: string
  // which screen draws this tile (see screens.ts)
  screen: LiveScreen
  // speed: combined score from the current inputs; total: the result once every judge has submitted
  score: number | null
  status: LiveDisplayStatus
  // place among all speed performances of the slot (also those on other displays), ties share a place
  rank: number | null
  // score compared to the best of the slot, 0..1
  share: number
  // jumps per time bucket since the run started
  pace: number[]
}

// A new record that is celebrated on the public displays right now (started on the queue dashboard).
export interface LiveCelebration {
  // changes with every start, so the displays can tell a repeated celebration from the running one
  id: string
  // server time (ms) until the displays show it
  until: number
  // how a record of its list is called, e.g. "Schweizer Rekord"
  recordLabel: string
  recordName: string
  recordGroup: string
  value: number
  unit: string
  improvement: number
  performerName: string
  clubName: string
  locationName: string
  previousValue: number
  previousHolder: string
  previousEvent: string
}

export interface LiveDisplayView {
  tournamentId: string
  slotNumber: number | null
  displayKey: string
  displayName: string
  // false: no such display is set up, all fields are shown
  configured: boolean
  paceBucketSeconds: number
  run: LiveRun | null
  celebration: LiveCelebration | null
  tiles: LiveDisplayTile[]
}

export interface ILiveContext {
  // the definitions (criteria, categories) were changed: forget what is kept of them
  resetDefinitions: () => void
  // the whole database was replaced: forget everything that was read from it
  resetAll: () => void
  // judge device -> server
  setJudgeState: (tournamentId: string, input: LiveJudgeInput) => Promise<{ ok: boolean, rev?: string, error?: string }>
  getJudgeRev: (tournamentId: string, performanceId: string, judgeId: string, criteriaId: string) => string | null
  // a judge device asked for the queue: it is switched on and reaches the server
  seen: (tournamentId: string, judgeId: string) => void
  // server internal notifications
  onRawPoint: (rawPoint: { tournamentId: string, performanceId: string, judgeId: string, judgeName: string, criteriaId: string, subCriteriaPoints: unknown, timestamp?: Date | string | null }) => void
  onQueueChanged: (tournamentId: string) => void
  // the sound track of the current slot is playing at this position (seconds): the run starts with its start beep
  startRun: (tournamentId: string, trackPositionSeconds: number) => Promise<LiveRun | null>
  stopRun: (tournamentId: string) => Promise<boolean>
  // show a new record of the tournament (key of NewCompetitionRecord) on all public displays for a while
  celebrate: (tournamentId: string, recordKey: string) => Promise<LiveCelebration | null>
  stopCelebration: (tournamentId: string) => void
  // sound: a device tells what it plays (null: nothing any more) / sends a command to the sound desks
  reportPlayback: (tournamentId: string, device: string, playback: unknown) => boolean
  soundCommand: (tournamentId: string, command: unknown) => { command: LiveSoundCommand | null, desks: number }
  invalidate: (tournamentId?: string) => void
  clear: (tournamentId: string) => void
  // dashboard / display
  getSlotView: (tournamentId: string) => Promise<LiveSlotView | null>
  // client: the device that listens; desk: it is a sound desk and plays the commands of the others
  subscribe: (tournamentId: string, listener: (view: LiveSlotView) => void, client?: { device: string, desk: boolean }) => () => void
  // public displays
  listDisplays: (tournamentId: string) => Promise<LiveDisplayConfig[]>
  saveDisplays: (tournamentId: string, displays: LiveDisplayConfig[]) => Promise<LiveDisplayConfig[]>
  listScreens: (tournamentId: string) => Promise<LiveScreenSetting[]>
  saveScreens: (tournamentId: string, screens: { [judgingRuleId: string]: string }) => Promise<LiveScreenSetting[]>
  getDisplayView: (tournamentId: string, displayKey: string) => Promise<LiveDisplayView | null>
  subscribeDisplay: (tournamentId: string, displayKey: string, listener: (view: LiveDisplayView) => void) => () => void
}
