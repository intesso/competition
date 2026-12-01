import { JudgeState } from '../lib/judgeState'
export interface Person {
  firstName: string
  lastName: string
  gender: 'male' | 'female' | 'diverse' | 'unknown' | null
  birthDate: string
}

export type TournamentPerson = Person & { id?: string, tournamentId: string };
export type TorunamentAthlete = TournamentPerson;
export type TorunamentJudge = TournamentPerson;

export interface Address {
  street: string
  houseNumber?: string
  zipCode: string
  city: string
  country: string
}

export interface Club extends Address {
  id?: string
  clubName: string
  associationId?: string
}

// ---------- reading an event package ----------
export interface PackageImportOptions {
  confirmJudgements: boolean
  restoreRawPoints: boolean
  restoreSound: boolean
}

// what an event package changes (or changed)
export interface PackageImportPreview {
  errors: string[]
  warnings: string[]
  tournament: { tournamentName: string, exists: boolean } | null
  ruleset: { rulesetName: string, rulesetVersion: string, exists: boolean } | null
  definitions: DefinitionsPreview | null
  reportDefinitions: { part: string, added: string[], removed: string[], changed: string[] }[]
  tests: RulesetTestRun | null
  plan: PlanPreview | null
  records: { recordListName: string, exists: boolean, added: number, changed: number, unchanged: number }[]
  displays: { displays: number, screens: number }
  rawPoints: { inPackage: number, restored: number }
  sound: { inPackage: number, restored: number }
}

export interface PackageImportResult {
  applied: boolean
  needsConfirmation: boolean
  preview: PackageImportPreview
}

// ---------- snapshots: the whole database as one file, for the backup folder and the spare computer ----------
export interface SnapshotRun {
  at: string
  reason: string
  file: string | null
  bytes: number
  rows: number
  error: string | null
  // 'none' there is no spare computer, 'ok' it took the snapshot over, 'refused' it is in use itself and keeps
  // its data, 'failed' it could not be reached or could not read the snapshot
  spare: 'none' | 'ok' | 'refused' | 'failed'
  spareError: string | null
}

export interface SnapshotStatus {
  source: string
  directory: string | null
  keep: number
  spare: string | null
  acceptsSnapshots: boolean
  running: boolean
  last: SnapshotRun | null
  lastRestore: { restoredAt: string, snapshotCreatedAt: string, reason: string, source: string, changedSince: boolean } | null
  files: { name: string, bytes: number, modifiedAt: string }[]
}

export interface SnapshotRestored {
  restored: boolean
  createdAt: string
  reason: string
  source: string
  rows: number
  tournaments: { tournamentName: string, slotNumber: number | null, rawPoints: number }[]
}

// ---------- managing the plan of a tournament ----------
export interface PlanJudge {
  // the judge device (J1, J2 …)
  judgeId: string
  judgeName: string
  criteriaName: string
}

// one performance of a plan with the judges planned for it
export interface PlannedPerformance {
  performanceName: string
  slotNumber: number
  locationName: string
  categoryName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  judges: PlanJudge[]
}

export interface StoredPerformance extends PlannedPerformance {
  performanceId: string
  // judges have entered something for it
  judged: boolean
}

export interface ManagedPlan {
  tournamentId: string
  tournamentName: string
  // names of the categories of the ruleset the tournament is judged by
  categories: string[]
  performances: StoredPerformance[]
}

export interface PlanChange {
  performanceName: string
  performanceId: string
  judged: boolean
  changes: { field: string, from: string, to: string }[]
  losesJudgements: boolean
}

// what applying a plan would do (or did) to the stored plan
export interface PlanPreview {
  errors: string[]
  added: PlannedPerformance[]
  changed: PlanChange[]
  removed: StoredPerformance[]
  unchanged: number
  // performances whose judgements are deleted when the plan is applied
  losingJudgements: string[]
  // rows of the file without slot and field: starts that are not planned yet
  unscheduled?: string[]
}

// ---------- registrations of the clubs (the file of the portal) ----------
export interface RegistrationPart { key: string, name: string, music: boolean }
export interface RegistrationDiscipline { key: string, name: string, minMembers: number, maxMembers: number, ageClasses: boolean, parts: RegistrationPart[] }
export interface RegistrationGroupMapping {
  discipline: string
  ageClass: string | null
  // part of the discipline -> category of the ruleset
  categories: { [partKey: string]: string }
  firstNumber: number | null
}
export interface RegistrationStart { teamId: string, part: string, partName: string, categoryName: string, performerName: string, performerNumber: number | null, clubName: string, performanceName: string, music: string | null }
export interface RegistrationPreview {
  errors: string[]
  warnings: string[]
  event: { eventName: string, eventDate: string } | null
  exportedAt: string | null
  clubs: number
  persons: number
  teams: number
  judges: number
  musicFiles: number
  musicNamed: number
  added: string[]
  removed: string[]
  changed: string[]
}
// a suggestion for slots and fields: the programme as blocks, in the order of the organiser
export interface ScheduleBlock { title: string, items: { discipline: string, ageClass: string | null, part: string }[], fieldsPerSlot: number, minutesPerSlot: number | null }
export interface ScheduleSettings { fields: string[], firstSlot: number, startTime: string | null, blocks: ScheduleBlock[] }
export interface ScheduleState { settings: ScheduleSettings, scheduled: number, unscheduled: number, judged: number, lastSlot: number }
export interface ScheduleResult {
  applied: boolean
  mode: 'all' | 'open'
  settings: ScheduleSettings
  proposal: {
    slots: { slotNumber: number, time: string | null, block: string, starts: (RegistrationStart & { slotNumber: number, locationName: string })[] }[]
    endTime: string | null
    warnings: string[]
  }
  plan: { errors: string[], added: number, changed: number, unchanged: number }
}
// a suggestion for the judges: so many per criteria of a block, taken from the judges that have the skill
export interface PanelSeat { criteriaName: string, judges: number, skill: string | null }
export interface JudgingSettings { devices: number, buffer: number }
export interface JudgingState {
  settings: JudgingSettings
  blocks: { title: string, starts: number, panel: PanelSeat[] }[]
  skills: string[]
  judges: number
  planned: number
  judged: number
}
export interface JudgingResult extends JudgingState {
  applied: boolean
  slots: { slotNumber: number, block: string, starts: { locationName: string, performerName: string, performerNumber: number | null, clubName: string, seats: { device: string, criteriaName: string, judgeName: string | null }[] }[] }[]
  load: { name: string, clubName: string, slots: number }[]
  warnings: string[]
  plan: { errors: string[], changed: number, unchanged: number }
}
export interface RegistrationState {
  tournament: { id: string, tournamentName: string }
  registration: { importedAt: string, exportedAt: string, eventName: string, eventDate: string, definition: { ageClasses: { name: string }[], disciplines: RegistrationDiscipline[] }, clubs: number, persons: number } | null
  categories: { categoryName: string, group?: string | null }[]
  mapping: { groups: RegistrationGroupMapping[], numbers: { [teamId: string]: number } }
  groups: { discipline: string, ageClass: string | null, teams: number }[]
  teams: { teamId: string, clubName: string, teamName: string, performerName: string, discipline: string, ageClass: string | null, number: number | null, members: string[] }[]
  judges: { name: string, clubName: string, skills: string[], availability: 'half' | 'full' | null, participant: boolean, remark: string | null }[]
  unmapped: string[]
  starts: {
    scheduled: (RegistrationStart & { slotNumber: number, locationName: string })[]
    unscheduled: RegistrationStart[]
    notRegistered: { performanceName: string, performerName: string, categoryName: string, slotNumber: number }[]
  }
  music: { wanted: number, scheduled: number, attached: number, missing: string[] }
}

export interface PlanResult {
  applied: boolean
  needsConfirmation: boolean
  preview: PlanPreview
}

// Tests of a ruleset per category and discipline: what the judges enter and what has to come out.
export interface RulesetTestResult {
  name: string
  categoryName: string
  // unchecked: the test expects nothing, it only shows what comes out
  outcome: 'passed' | 'failed' | 'unchecked'
  problems: string[]
  actual: { categoryPoint: number | null, criteria: { [criteriaName: string]: number | null } }
}

export interface RulesetTestRun {
  errors: string[]
  results: RulesetTestResult[]
  passed: number
  failed: number
  unchecked: number
}

// The report definitions of a ruleset: names, titles and orders of the rankings (see lib/reportDefinitions.ts).
export interface ReportDefinitionsInfo {
  // false: the ruleset has none of its own, the ones built into the program are used
  stored: boolean
  definitions: { [part: string]: unknown }
}

export interface ReportDefinitionsPreview {
  errors: string[]
  // the entries that differ from what is used now, per part
  changes: { part: string, added: string[], removed: string[], changed: string[] }[]
}

// ---------- managing the definitions of a ruleset ----------
export type DefinitionKind = 'judgingRules' | 'criteria' | 'categories' | 'combinations' | 'categoryWeights'

export interface DefinitionChange {
  kind: DefinitionKind
  name: string
  changes: { field: string, from: string, to: string }[]
}

// what csv files of the definitions change in a ruleset
export interface DefinitionsPreview {
  // the files that were recognised by their columns
  files: string[]
  errors: string[]
  added: DefinitionChange[]
  changed: DefinitionChange[]
  // stored rows the files do not hold: they stay, nothing is deleted
  notInFiles: { kind: DefinitionKind, name: string }[]
  unchanged: number
}

// One version of the judging rules, criteria, categories and combinations of an organiser.
// `current` marks the one new tournaments are judged by.
export interface Ruleset {
  id: string
  organiserId: string | null
  rulesetName: string
  rulesetVersion: string
  current?: boolean
}

// A club, a federation or another body that organises competitions.
export type OrganisationKind = 'club' | 'federation' | 'other'
export interface Organisation {
  id: string
  organisationName: string
  organisationKind: OrganisationKind
}

export interface Tournament extends Address {
  id?: string
  tournamentName: string
  // the organisation the tournament, its rules and its records belong to, and the one that carries it out
  organiserId?: string | null
  hostId?: string | null
  // the version of the ruleset the tournament is judged by
  rulesetId?: string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tournamentCoordinates?: any
  competition?: string
  tournamentStartTime: string
  tournamentEndTime: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  logo?: any
}

export interface Location {
  id?: string
  tournamentId: string
  locationName: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  locationCoordinates?: any
}

export interface Category {
  id?: string
  judgingRuleId: string
  categoryName: string
  competition: string
  discipline: string
  group: string
  level: string
  type: string
  // time between start and end signal, in seconds (empty: no fixed time)
  durationSeconds?: number | null
  // relays: time per skipper
  sectionSeconds?: number | null
  // sound track of the discipline (path below the sounds folder) and the position of its start beep
  soundFile?: string | null
  soundStartSeconds?: number | null
}

export interface Criteria {
  id?: string
  judgingRuleId: string
  criteriaName: string
  criteriaDescription: string
  criteriaWeight: number
  criteriaUiLayout: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  subCriteriaDefinition: SubCriteriaDefinition
}

export interface RawPoint {
  performanceId: string
  tournamentJudgeId?: string
  judgeId: string
  judgeName: string
  criteriaId: string
  subCriteriaPoints: SubCriteriaValue
  timestamp: string
}

export interface SubCriteriaDefinition {
  [subCriteriaName: string]: SubCriteriaProps
}

export interface SubCriteriaValue {
  [subCriteriaName: string]: SubCriteriaValueProps
}

export interface UiPositionSubCriteriaValue {
  [uiPosition: string]: SubCriteriaValueProps
}

export interface CategoryPointDetails {
  [key: string]: CategoryPointDetail[]
}

export type CategoryPointDetail = CategoryPoint & {
  criteriaPoints: CriteriaPoints
  clubName: string | undefined
  performerName: string | undefined
  performanceName: string | undefined
  performerNumber: number | null | undefined
  slotNumber: number | string | null | undefined
  locationName: string | null | undefined
}

interface CategoryPoint {
  id: string
  categoryId: Category['id']
  categoryPoint: (number) | null
  createdAt: (Date) | null
  createdBy: (string) | null
  criteriaPoints: CriteriaPoints | null
  disqualified: (boolean) | null
  performanceId: Performance['id']
  performerId: Performer['id']
  tournamentId: Tournament['id']
  updatedAt: (Date) | null
  updatedBy: (string) | null
}

export interface SubCriteriaProps {
  rangeEnd: number
  rangeStart: number
  subCriteriaName: string
  subCriteriaDescription: string
  subCriteriaWeight: number
  valueType: 'integer' | 'number' | 'float' | 'boolean'
  step: number
  uiPosition: string
}

export type SubCriteriaValueProps = SubCriteriaProps & { value: number}

export type SubCriteriaPoints = SubCriteriaValueProps & { calculatedPoints: number }

export interface CriteriaPoints {
  [key: string]: {
    judges: JudgeCriteria[]
    criteriaId: string
    criteriaName: string
    criteriaWeight: number
    calculatedAggregationMethod: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    calculatedAggregatedCriteriaStats: any
    calculatedAggregatedCriteriaPoints: number
    calculatedAggregatedCriteriaPointsRaw: number
  }
}

export interface JudgeCriteria {
  judgeId: string
  judgeName: string
  subCriteriaPoints: {
    [key: string]: SubCriteriaPoints
  }
  calculatedCriteriaPoints: number
}

export interface JudgingRule {
  id?: string
  judgingRuleDescription: string | null
  judgingRuleName: string
}

export interface Performance {
  id?: string
  tournamentId: string
  locationId: string
  categoryId: string
  clubId: string
  performerId: string
  slotNumber: number | null
  judges: PerformanceJudge[]
  performanceName: string
  performanceNumber: number | null
  performanceStartTime: string | null
  disqualified: boolean | null
}

export interface Performer {
  id?: string
  tournamentId: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tournamentAthletes: any
  performerName: string
  performerNumber?: string
}

export interface TournamentPlanDetails {
  tournamentId: string
  tournamentName: string
  slotNumber: number | string
  locationId: string
  locationName: string
  categoryId: string
  categoryName: string
  performerId: string
  performerName: string
  performerNumber?: string
  tournamentAthletes: string[]
  clubId: string
  clubName: string
  clubAddressId: string
  performanceId: string
  performanceName: string
  judges: PerformanceJudge[]
}

export interface PerformanceJudge {
  judgeId: string
  judgeName: string
  criteriaName: string
}

export interface CurrentQueueUIResponse {
  path: string
  query: {
    slotNumber: number | null
    tournamentId: string
    performanceId: string
    performerId: string
    categoryId: string
    criteriaId: string
    judgeId: string
    judgeName: string
    criteriaName: string
  }
  // revision of the interim state the server holds for this judgement (see useLiveJudgeState)
  live?: { rev: string | null }
}

export interface CurrentTournament {
  tournamentName: string
}

export interface TournamentQueue {
  id: string
  tournamentId: string
  slotNumber: number
  status?: TournamentQueueStatus[]
  runs: TournamentQueueRun[]
  mode: TournamentQueueMode
}

export type TournamentQueueMode = 'normal' | 'reset' | 'pause' | 'message'

export interface TournamentQueueStatus {
  judgeId: string
  judgeName: string
  criteriaName: string
  sent: string| null
  // live state reported by the judge device: open | started | sent | changed | error
  state?: JudgeState
  // false: the judge device does not reach the server (undefined: server without this information)
  connected?: boolean
}

// interim state a judge device reports while the judge is entering (memory only on the server)
export interface LiveJudgeInput {
  performanceId: string
  judgeId: string
  judgeName: string
  criteriaId: string
  status: JudgeState
  rev: string
  subCriteriaPoints: { [subCriteriaName: string]: { subCriteriaName: string, value: number } }
}

export interface LiveJudgeView {
  judgeId: string
  judgeName: string
  criteriaName: string
  performanceId: string
  state: JudgeState
  sent: string | null
  connected: boolean
}

export interface LivePerformanceView {
  performanceId: string
  performanceName: string
  locationName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  categoryName: string
  disqualified: boolean
  complete: boolean
  points: number | null
  criteria: {
    [criteriaName: string]: {
      points: number | null
      raw: number | null
      hint: string | null
      error: string | null
      judges: { judgeId: string, points: number | null }[]
    }
  }
}

// a timed run of the current slot, started with its sound track (server time, ms)
export interface LiveRun {
  startAt: number
  endAt: number | null
  sectionSeconds: number | null
}

// --- sound: who plays and what is playing (see backend/src/live/sound.ts) ---

export type SoundKind = 'track' | 'music' | 'jingle'

// what a deck plays: a sound file below the sounds folder
export interface SoundItem {
  // 'track|<file>' for the track of a slot, the performanceId for a music, the file for a jingle
  key: string
  kind: SoundKind
  title: string
  file: string
  // track with a start beep: the run of the slot starts with it (no pause, no seeking)
  timed: boolean
}

export interface LivePlayback {
  device: string
  item: SoundItem
  status: 'playing' | 'paused'
  // where the sound was at reportedAt (server time, ms)
  positionSeconds: number
  reportedAt: number
  durationSeconds: number | null
}

export type LiveSoundAction = 'play' | 'pause' | 'resume' | 'stop' | 'seek' | 'record' | 'recordStop'

// a command for the sound desks, from a device that does not play itself
export interface LiveSoundCommand {
  id: string
  at: number
  action: LiveSoundAction
  item?: SoundItem
  positionSeconds?: number
  fadeMs?: number
}

export interface LiveSoundView {
  // sound desks (/admin/sound) connected right now
  desks: number
  playback: LivePlayback | null
  command: LiveSoundCommand | null
}

export interface SoundFile {
  file: string
  name: string
}

// what the jingle board can play: the jingles of the event and the other folders of the sounds folder
export interface SoundLibrary {
  jingles: SoundFile[]
  folders: { name: string, files: SoundFile[] }[]
}

export interface LiveSlotView {
  tournamentId: string
  slotNumber: number | null
  run: LiveRun | null
  sound: LiveSoundView
  // the record on the public displays right now, and the keys of the records that were shown already
  celebration: LiveCelebration | null
  celebrated: string[]
  judges: LiveJudgeView[]
  performances: LivePerformanceView[]
  // time of the server when the message was sent (pushed views only)
  serverTime?: number
}

export interface TournamentQueueRun {
  status: {
    [key: string]: string
  }
  slotStart: string
  slotNumber: number
}

export interface ReportFormat {
  [key: string]: ReportItemFormat[]
}

export interface ReportItemFormat {
  [key: string]: string | number
}

// Records are kept in lists (e.g. the Swiss records, the records of a cup). The label is how one record of
// a list is called where a new one is announced, e.g. "Schweizer Rekord".
export interface RecordList {
  id: string
  organiserId: string | null
  organiserName?: string
  recordListName: string
  recordLabel: string
}

export interface CompetitionRecord {
  id: string
  categoryId: string
  categoryName?: string
  recordName: string
  recordGroup: string
  recordCondition: string | null
  recordValue: number
  recordUnit: string
  teamName: string | null
  clubName: string | null
  athletes: string | null
  eventName: string
  tournamentId: string | null
  performanceId: string | null
  recordListId: string | null
  recordListName?: string
  recordLabel?: string
  current?: boolean
}

export interface RecordHolder {
  value: number
  teamName: string | null
  clubName: string | null
  eventName: string
}

export interface NewCompetitionRecord {
  key: string
  recordListId: string | null
  recordListName: string
  recordLabel: string
  categoryId: string
  categoryName: string
  recordName: string
  recordGroup: string
  recordCondition: string | null
  recordUnit: string
  value: number
  improvement: number
  previous: RecordHolder
  performanceId: string
  performanceName: string
  performerName: string
  clubName: string
  slotNumber: number | null
  locationName: string
  achievedAt: string
  stillRecord: boolean
  confirmed: boolean
  confirmedRecordId: string | null
}

// --- public live displays (beamers) ---

// one beamer and the fields (locations) it shows, in display order
export interface LiveDisplayConfig {
  displayKey: string
  displayName: string
  locations: string[]
}

export type LiveDisplayStatus = 'waiting' | 'live' | 'result' | 'review'

// screens of the public display, chosen per judging rule (defined in backend/src/live/screens.ts)
export type LiveScreen = 'speed' | 'total' | 'info' | 'none'

export interface LiveScreenSetting {
  judgingRuleId: string
  judgingRuleName: string
  judgingRuleDescription: string
  screen: LiveScreen
  defaultScreen: LiveScreen
  options: { key: LiveScreen, label: string, description: string }[]
}

// what the audience sees for one field (combined score only, nothing about single judges)
export interface LiveDisplayTile {
  performanceId: string
  locationName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  categoryName: string
  // which screen draws this tile
  screen: LiveScreen
  score: number | null
  status: LiveDisplayStatus
  rank: number | null
  share: number
  // jumps per time bucket since the run started
  pace: number[]
}

// a new record that the public displays celebrate right now (started on the tournament queue dashboard)
export interface LiveCelebration {
  // changes with every start
  id: string
  // server time (ms) until the displays show it
  until: number
  // how a record of its list is called, e.g. "Schweizer Rekord"
  recordLabel?: string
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
  configured: boolean
  paceBucketSeconds: number
  run: LiveRun | null
  celebration: LiveCelebration | null
  tiles: LiveDisplayTile[]
  serverTime?: number
}

// --- sound: tracks of the disciplines and the music of the teams ---

// the track of a counted discipline or of the compulsory: one sound for all performances of the slot
export interface SlotTrack {
  file: string
  exists: boolean
  categoryName: string
  startSeconds: number | null
  durationSeconds: number | null
  sectionSeconds: number | null
}

// the music a team handed in for one performance (file: null if nothing is uploaded)
export interface PerformanceMusic {
  performanceId: string
  slotNumber: number | null
  locationName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  categoryName: string
  file: string | null
}

export interface SlotSound {
  tournamentId: string
  slotNumber: number | null
  track: SlotTrack | null
  music: PerformanceMusic[]
}
