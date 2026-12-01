import axios from 'axios'
import { createContext } from 'react'
import {
  Category,
  CategoryPointDetails,
  Club,
  CompetitionRecord,
  Criteria,
  CurrentQueueUIResponse,
  CurrentTournament,
  JudgingRule,
  DefinitionsPreview,
  LiveDisplayConfig,
  ManagedPlan,
  PackageImportOptions,
  PackageImportPreview,
  PackageImportResult,
  RegistrationGroupMapping,
  RegistrationPreview,
  JudgingResult,
  JudgingSettings,
  JudgingState,
  PanelSeat,
  RegistrationState,
  ScheduleResult,
  ScheduleSettings,
  ScheduleState,
  SnapshotRestored,
  SnapshotRun,
  SnapshotStatus,
  PlannedPerformance,
  PlanPreview,
  PlanResult,
  Organisation,
  OrganisationKind,
  RecordList,
  ReportDefinitionsInfo,
  ReportDefinitionsPreview,
  RulesetTestRun,
  Ruleset,
  LiveJudgeInput,
  LiveCelebration,
  LivePlayback,
  LiveRun,
  LiveSoundCommand,
  LiveScreenSetting,
  Location,
  NewCompetitionRecord,
  Performance,
  PerformanceMusic,
  Performer,
  RawPoint,
  ReportFormat,
  SlotSound,
  SoundLibrary,
  TorunamentAthlete,
  TorunamentJudge,
  Tournament,
  TournamentPerson,
  TournamentPlanDetails,
  TournamentQueue,
  TournamentQueueMode
} from './ApiContextInterface'

export interface Api {
  serverBaseUrl: string
  // person
  addClub: (club: Club) => Promise<void>
  listClubs: () => Promise<Club[]>
  // tournament
  getCurrentTournamentName: () => Promise<CurrentTournament>
  getTournamentQueue: (tournamentId: string) => Promise<TournamentQueue>
  setTournamentQueue: (tournamentId: string, slotNumber: number) => Promise<TournamentQueue>
  setTournamentQueueMode: (tournamentId: string, mode: TournamentQueueMode) => Promise<TournamentQueue>
  moveQueueForward: (tournamentId: string) => Promise<TournamentQueue>
  moveQueueBackward: (tournamentId: string) => Promise<TournamentQueue>
  listTournamentPlan: (tournamentId: string) => Promise<TournamentPlanDetails[]>
  listTournaments: () => Promise<Tournament[]>
  getTournamentQueueForJudge: (tournamentId: string, judgeId: string, viewer?: boolean) => Promise<CurrentQueueUIResponse | null>
  addTournament: (tournament: Tournament) => Promise<void>
  getTournament: (id: string) => Promise<Tournament | null>
  getTournamentByName: (tournamentName: string) => Promise<Tournament | null>
  addTournamentAthlete: (person: TournamentPerson) => Promise<TournamentPerson>
  getTournamentAthlete: (tournamentId: string, id: string) => Promise<TournamentPerson | null>
  listTournamentAthletes: (tournamentId: string) => Promise<TournamentPerson[]>
  addTournamentJudge: (person: TournamentPerson) => Promise<TournamentPerson>
  getTournamentJudge: (tournamentId: string, id: string) => Promise<TournamentPerson | null>
  listTournamentJudges: (tournamentId: string) => Promise<TournamentPerson[]>
  addPerformer: (performer: Performer) => Promise<Performer>
  getPerformer: (tournamentId: string, id: string) => Promise<Performer | null>
  listPerformer: (tournamentId: string) => Promise<Performer[]>
  addPerformance: (performance: Performance) => Promise<Performance>
  getPerformance: (tournamentId: string, id: string) => Promise<Performance | null>
  listPerformances: (tournamentId: string) => Promise<Performance[]>
  disqualifyPerformance: (tournamentId: string, performanceId: string, disqualified: boolean) => Promise<Performance | null>
  getLocation: (tournamentId: string, id: string) => Promise<Location | null>
  listLocations: (tournamentName: string) => Promise<Location[]>
  addLocation: (location: Location) => Promise<Location>
  modifyLocation: (location: Location) => Promise<Location>
  removeLocation: (location: Location) => Promise<void>

  // judging
  // rulesetId: only the categories of that ruleset (the ruleset of a tournament)
  listCategories: (rulesetId?: string | null) => Promise<Category[]>
  // managing the plan of a tournament
  getManagedPlan: (tournamentId: string) => Promise<ManagedPlan | null>
  previewPlan: (tournamentId: string, csv: string, removeMissing: boolean) => Promise<PlanPreview>
  applyPlan: (tournamentId: string, csv: string, removeMissing: boolean, confirmJudgements: boolean) => Promise<PlanResult>
  savePlannedPerformance: (tournamentId: string, performanceId: string | null, performance: PlannedPerformance, confirmJudgements: boolean) => Promise<PlanResult>
  removePlannedPerformance: (tournamentId: string, performanceId: string, confirmJudgements: boolean) => Promise<PlanResult>
  getPlanExportUrl: (tournamentId: string) => string
  // reading an event package (a zip file): what it would change, and reading it completely or not at all
  previewEventPackage: (file: Blob, options: PackageImportOptions) => Promise<PackageImportPreview>
  importEventPackage: (file: Blob, options: PackageImportOptions) => Promise<PackageImportResult>
  // the registrations of the clubs for a tournament (the file of the portal): the state, what a file would change,
  // reading it, the mapping of parts to categories, start numbers, music, and the lists as csv
  getRegistration: (tournamentId: string) => Promise<RegistrationState>
  previewRegistration: (tournamentId: string, file: Blob) => Promise<RegistrationPreview>
  readRegistration: (tournamentId: string, file: Blob) => Promise<{ applied: boolean, preview: RegistrationPreview }>
  saveRegistrationMapping: (tournamentId: string, groups: RegistrationGroupMapping[]) => Promise<RegistrationState>
  assignStartNumbers: (tournamentId: string, renumber: boolean) => Promise<RegistrationState>
  attachRegistrationMusic: (tournamentId: string) => Promise<{ attached: number }>
  getRegistrationCsvUrl: (tournamentId: string, list: 'plan-template' | 'participants' | 'judges') => string
  // a suggestion for slots and fields from the registrations: the settings, and the suggestion shown or applied
  getSchedule: (tournamentId: string) => Promise<ScheduleState | null>
  suggestSchedule: (tournamentId: string, settings: ScheduleSettings, mode: 'all' | 'open', apply: boolean) => Promise<ScheduleResult>
  // a suggestion for the judges of the planned starts: the settings, and the suggestion shown or applied
  getJudging: (tournamentId: string) => Promise<JudgingState | null>
  suggestJudging: (tournamentId: string, settings: JudgingSettings, panels: PanelSeat[][], apply: boolean) => Promise<JudgingResult>
  // snapshots of the whole database: where they go and the last one, one now (force: the spare computer takes it
  // even when it is in use), one as a download, a stored one, and replacing the database of this computer by one
  getSnapshotStatus: () => Promise<SnapshotStatus>
  createSnapshot: (force?: boolean) => Promise<SnapshotRun>
  getSnapshotDownloadUrl: () => string
  getSnapshotFileUrl: (name: string) => string
  restoreSnapshot: (file: Blob) => Promise<SnapshotRestored>
  // the event package of a tournament as a zip file (ruleset, plan, records, displays, results; sound when asked for)
  getEventPackageUrl: (tournamentId: string, sound: boolean) => string
  listRulesets: () => Promise<Ruleset[]>
  // csv files of the definitions of a ruleset: what they change, applying them, and the stored definitions as csv
  previewDefinitions: (rulesetId: string, files: string[]) => Promise<DefinitionsPreview>
  applyDefinitions: (rulesetId: string, files: string[]) => Promise<{ applied: boolean, preview: DefinitionsPreview }>
  getDefinitionsExportUrl: (rulesetId: string, file: string) => string
  // tests per category: the text of a JSON or csv file with test cases, run through the calculation engine
  runRulesetTests: (rulesetId: string, text: string) => Promise<RulesetTestRun>
  getRulesetTestTemplateUrl: (rulesetId: string) => string
  // the report definitions of a ruleset as one JSON object
  getReportDefinitions: (rulesetId: string) => Promise<ReportDefinitionsInfo | null>
  getReportDefinitionsExportUrl: (rulesetId: string) => string
  previewReportDefinitions: (rulesetId: string, definitions: unknown) => Promise<ReportDefinitionsPreview>
  saveReportDefinitions: (rulesetId: string, definitions: unknown) => Promise<{ applied: boolean, preview: ReportDefinitionsPreview }>
  // current true: new tournaments are judged by this ruleset from now on
  updateRuleset: (id: string, ruleset: { rulesetName?: string, rulesetVersion?: string, organiserId?: string | null, current?: boolean }) => Promise<Ruleset | null>
  setTournamentRuleset: (tournamentId: string, rulesetId: string) => Promise<Tournament | null>
  getCategory: (id: string) => Promise<Category | null>
  listCriteria: (categoryId: string) => Promise<Criteria[]>
  getCriteria: (id: string) => Promise<Criteria | null>
  getJudgingRuleByCategoryId: (categoryId: string) => Promise<JudgingRule | null>
  getJudgingRule: (id: string) => Promise<JudgingRule | null>
  addRawPoint: (rawPoint: RawPoint) => Promise<RawPoint>
  getRawPointForJudge: (performanceId: string, judgeId: string, criteriaId: string) => Promise<RawPoint>
  // ranks (calculatiom)
  getCategoryPoints: (tournamentId: string) => Promise<CategoryPointDetails>
  getCategoryRanks: (tournamentId: string) => Promise<ReportFormat>
  getCombinationRanks: (tournamentId: string) => Promise<ReportFormat>
  calculateAllPoints: (tournamentId: string) => Promise<void>
  calculateAllCategoryRanks: (tournamentId: string) => Promise<void>
  calculateAllCombinationRanks: (tournamentId: string) => Promise<void>
  deleteAllCalculations: (tournamentId: string) => Promise<void>
  // organisations (clubs, federations), organiser and host of a tournament
  listOrganisations: () => Promise<Organisation[]>
  addOrganisation: (organisationName: string, organisationKind: OrganisationKind) => Promise<Organisation>
  setTournamentOrganisations: (tournamentId: string, organisations: { organiserId?: string | null, hostId?: string | null }) => Promise<Tournament | null>
  // records and the lists they are kept in
  listRecords: () => Promise<CompetitionRecord[]>
  listRecordLists: () => Promise<RecordList[]>
  updateRecordList: (id: string, recordList: { recordListName?: string, recordLabel?: string, organiserId?: string | null }) => Promise<RecordList | null>
  listNewRecords: (tournamentId: string) => Promise<NewCompetitionRecord[]>
  confirmNewRecord: (tournamentId: string, performanceId: string, recordGroup: string, recordListId?: string | null) => Promise<CompetitionRecord | null>
  removeRecord: (id: string) => Promise<boolean>
  // live (interim states of the judge devices)
  sendJudgeState: (tournamentId: string, input: LiveJudgeInput) => Promise<{ ok: boolean, rev?: string, error?: string }>
  // public live displays (beamers)
  listLiveDisplays: (tournamentId: string) => Promise<LiveDisplayConfig[]>
  saveLiveDisplays: (tournamentId: string, displays: LiveDisplayConfig[]) => Promise<LiveDisplayConfig[]>
  listLiveScreens: (tournamentId: string) => Promise<LiveScreenSetting[]>
  saveLiveScreens: (tournamentId: string, screens: { [judgingRuleId: string]: string }) => Promise<LiveScreenSetting[]>
  // sound: tracks of the disciplines, music of the teams, timed runs
  getSlotSound: (tournamentId: string) => Promise<SlotSound | null>
  listMusic: (tournamentId: string) => Promise<PerformanceMusic[]>
  uploadMusic: (tournamentId: string, performanceId: string, file: File) => Promise<{ file: string }>
  removeMusic: (tournamentId: string, performanceId: string) => Promise<boolean>
  getSoundUrl: (file: string) => string
  // the jingle of a new record: a sound file of the event (file: null = the built-in fanfare)
  getRecordJingle: () => Promise<{ file: string | null }>
  uploadRecordJingle: (file: File) => Promise<{ file: string }>
  removeRecordJingle: () => Promise<boolean>
  // jingle board: the jingles of the event and the other sound files of the sounds folder
  getSoundLibrary: () => Promise<SoundLibrary>
  uploadJingle: (file: File) => Promise<{ file: string }>
  removeJingle: (file: string) => Promise<boolean>
  // a device tells what it plays (null: nothing any more) / sends a command to the sound desks
  reportPlayback: (tournamentId: string, device: string, playback: Omit<LivePlayback, 'device' | 'reportedAt'> | null) => Promise<{ ok: boolean }>
  sendSoundCommand: (tournamentId: string, command: Omit<LiveSoundCommand, 'id' | 'at'>) => Promise<{ command: LiveSoundCommand, desks: number }>
  startRun: (tournamentId: string, trackPositionSeconds: number) => Promise<{ run: LiveRun | null, serverTime: number }>
  stopRun: (tournamentId: string) => Promise<{ stopped: boolean, serverTime: number }>
  celebrateRecord: (tournamentId: string, recordKey: string) => Promise<{ celebration: LiveCelebration | null, serverTime: number }>
  stopCelebration: (tournamentId: string) => Promise<{ celebration: null, serverTime: number }>
}

export function provideApiContext (): Api {
  const { serverAddress } = getEnvVariables()
  const serverBaseUrl = serverAddress

  const headers = {}

  // API REST call methods
  async function addClub (club: Club) {
    const data = club
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/people/clubs`,
        method: 'POST',
        data
      })
    ).data
  }

  async function listClubs () {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/people/clubs`,
        method: 'GET'
      })
    ).data as Club[]
  }

  async function getCurrentTournamentName () {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/current`,
        method: 'GET'
      })
    ).data as CurrentTournament
  }

  async function addTournament (tournament: Tournament) {
    const data = tournament
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments`,
        method: 'POST',
        data
      })
    ).data
  }

  async function getTournament (id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${id}`,
        method: 'GET'
      })
    ).data as Tournament | null
  }

  async function getTournamentByName (tournamentName: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/?tournamentName=${tournamentName}`,
        method: 'GET'
      })
    ).data as Tournament | null
  }

  async function listTournaments () {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments`,
        method: 'GET'
      })
    ).data as Tournament[]
  }

  // viewer: an admin looks at the screen of a judge; the judge device itself does not count as connected by this
  async function getTournamentQueueForJudge (tournamentId: string, judgeId: string, viewer = false) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/queue?judgeId=${judgeId}${viewer ? '&viewer=true' : ''}`,
        method: 'GET'
      })
    ).data as CurrentQueueUIResponse | null
  }

  async function getTournamentQueue (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/queue`,
        method: 'GET'
      })
    ).data as TournamentQueue
  }

  async function setTournamentQueue (tournamentId: string, slotNumber: number) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/queue/${slotNumber}`,
        method: 'PUT'
      })
    ).data as TournamentQueue
  }

  async function setTournamentQueueMode (tournamentId: string, mode: TournamentQueueMode) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/queue/mode/${mode}`,
        method: 'PUT'
      })
    ).data as TournamentQueue
  }

  async function getTournamentAthlete (tournamentId: string, id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/athletes/${id}`,
        method: 'GET'
      })
    ).data as TorunamentAthlete
  }

  async function listTournamentAthletes (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/athletes`,
        method: 'GET'
      })
    ).data as TorunamentAthlete[]
  }

  async function addTournamentAthlete (athlete: TorunamentAthlete) {
    const data = athlete
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${athlete.tournamentId}/athletes`,
        method: 'POST',
        data
      })
    ).data as TorunamentAthlete
  }

  async function getTournamentJudge (tournamentId: string, id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/judges/${id}`,
        method: 'GET'
      })
    ).data as TorunamentJudge
  }

  async function addTournamentJudge (judge: TorunamentJudge) {
    const data = judge
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${judge.tournamentId}/judges`,
        method: 'POST',
        data
      })
    ).data as TorunamentJudge
  }

  async function listTournamentJudges (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/judges`,
        method: 'GET'
      })
    ).data as TorunamentJudge[]
  }

  async function listLocations (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/locations`,
        method: 'GET'
      })
    ).data as Location[]
  }

  async function getLocation (tournamentId: string, id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/locations/${id}`,
        method: 'GET'
      })
    ).data as Location | null
  }

  async function addLocation (location: Location) {
    const data = location
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${location.tournamentId}/locations`,
        method: 'POST',
        data
      })
    ).data
  }

  async function modifyLocation (location: Location) {
    const data = location
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${location.tournamentId}/locations/${location.id}`,
        method: 'PUT',
        data
      })
    ).data
  }

  async function removeLocation (location: Location) {
    const data = location
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${location.tournamentId}/locations/${location.id}`,
        method: 'DELETE',
        data
      })
    ).data
  }

  async function addPerformer (performer: Performer) {
    const data = performer
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${performer.tournamentId}/performers`,
        method: 'POST',
        data
      })
    ).data
  }

  async function listPerformer (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/performers`,
        method: 'GET'
      })
    ).data as Performer[]
  }

  async function getPerformer (tournamentId: string, id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/performers/${id}`,
        method: 'GET'
      })
    ).data as Performer | null
  }

  async function addPerformance (performance: Performance) {
    const data = performance
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${performance.tournamentId}/performances`,
        method: 'POST',
        data
      })
    ).data
  }

  async function listPerformances (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/performances`,
        method: 'GET'
      })
    ).data as Performance[]
  }

  async function getPerformance (tournamentId: string, id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/performances/${id}`,
        method: 'GET'
      })
    ).data as Performance | null
  }

  async function disqualifyPerformance (tournamentId: string, performanceId: string, disqualified: boolean) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/performances/${performanceId}/disqualified/${disqualified}`,
        method: 'PUT'
      })
    ).data as Performance | null
  }

  async function listTournamentPlan (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/plan`,
        method: 'GET'
      })
    ).data as TournamentPlanDetails[]
  }

  async function getCategory (id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/judging/categories/${id}`,
        method: 'GET'
      })
    ).data as Category | null
  }

  async function listCategories (rulesetId?: string | null) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/judging/categories${rulesetId ? `?rulesetId=${rulesetId}` : ''}`,
        method: 'GET'
      })
    ).data as Category[]
  }

  async function getCriteria (id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/judging/criteria/${id}`,
        method: 'GET'
      })
    ).data as Criteria | null
  }

  async function listCriteria (categoryId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/judging/criteria?categoryId=${categoryId}`,
        method: 'GET'
      })
    ).data as Criteria[]
  }

  async function getJudgingRule (id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/judging/judging-rule/${id}`,
        method: 'GET'
      })
    ).data as JudgingRule | null
  }

  async function getJudgingRuleByCategoryId (categoryId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/judging/judging-rule?categoryId=${categoryId}`,
        method: 'GET'
      })
    ).data as JudgingRule | null
  }

  async function addRawPoint (points: RawPoint) {
    const data = points
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/judging/raw-points`,
        method: 'POST',
        data
      })
    ).data
  }

  async function getRawPointForJudge (performanceId: string, judgeId: string, criteriaId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/judging/raw-points/judges`,
        method: 'GET',
        params: { performanceId, judgeId, criteriaId }
      })
    ).data
  }

  async function moveQueueForward (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/queue/next`,
        method: 'PUT'
      })
    ).data
  }

  async function moveQueueBackward (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/tournaments/${tournamentId}/queue/back`,
        method: 'PUT'
      })
    ).data
  }

  async function getCategoryPoints (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/calculations/${tournamentId}/points`,
        method: 'GET'
      })
    ).data as CategoryPointDetails
  }

  async function getCategoryRanks (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/calculations/${tournamentId}/category-ranks`,
        method: 'GET'
      })
    ).data as ReportFormat
  }

  async function getCombinationRanks (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/calculations/${tournamentId}/combination-ranks`,
        method: 'GET'
      })
    ).data as ReportFormat
  }

  async function calculateAllPoints (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/calculations/${tournamentId}/points`,
        method: 'POST'
      })
    ).data
  }

  async function calculateAllCategoryRanks (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/calculations/${tournamentId}/category-ranks`,
        method: 'POST'
      })
    ).data
  }

  async function calculateAllCombinationRanks (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/calculations/${tournamentId}/combination-ranks`,
        method: 'POST'
      })
    ).data
  }

  async function deleteAllCalculations (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/calculations/${tournamentId}`,
        method: 'DELETE'
      })
    ).data
  }

  async function listRecords () {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/records`,
        method: 'GET'
      })
    ).data as CompetitionRecord[]
  }

  async function listNewRecords (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/records/tournaments/${tournamentId}/new`,
        method: 'GET'
      })
    ).data as NewCompetitionRecord[]
  }

  async function confirmNewRecord (tournamentId: string, performanceId: string, recordGroup: string, recordListId?: string | null) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/records/tournaments/${tournamentId}/confirm`,
        method: 'POST',
        data: { performanceId, recordGroup, recordListId }
      })
    ).data as CompetitionRecord | null
  }

  async function listRecordLists () {
    return (await axios({ headers, url: `${serverBaseUrl}/api/records/lists`, method: 'GET' })).data as RecordList[]
  }

  async function updateRecordList (id: string, recordList: { recordListName?: string, recordLabel?: string, organiserId?: string | null }) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/records/lists/${id}`, method: 'PUT', data: recordList })).data as RecordList | null
  }

  async function getManagedPlan (tournamentId: string) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/tournaments/${tournamentId}/plan/managed`, method: 'GET' })).data as ManagedPlan | null
  }

  async function previewPlan (tournamentId: string, csv: string, removeMissing: boolean) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/tournaments/${tournamentId}/plan/preview`, method: 'POST', data: { csv, removeMissing } })).data as PlanPreview
  }

  async function applyPlan (tournamentId: string, csv: string, removeMissing: boolean, confirmJudgements: boolean) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/tournaments/${tournamentId}/plan/apply`, method: 'POST', data: { csv, removeMissing, confirmJudgements } })).data as PlanResult
  }

  async function savePlannedPerformance (tournamentId: string, performanceId: string | null, performance: PlannedPerformance, confirmJudgements: boolean) {
    const url = `${serverBaseUrl}/api/tournaments/${tournamentId}/plan/performances${performanceId ? `/${performanceId}` : ''}`
    return (await axios({ headers, url, method: performanceId ? 'PUT' : 'POST', data: { performance, confirmJudgements } })).data as PlanResult
  }

  async function removePlannedPerformance (tournamentId: string, performanceId: string, confirmJudgements: boolean) {
    const url = `${serverBaseUrl}/api/tournaments/${tournamentId}/plan/performances/${performanceId}${confirmJudgements ? '?confirmJudgements=true' : ''}`
    return (await axios({ headers, url, method: 'DELETE' })).data as PlanResult
  }

  const packageQuery = (options: PackageImportOptions) => `confirmJudgements=${options.confirmJudgements}&restoreRawPoints=${options.restoreRawPoints}&restoreSound=${options.restoreSound}`

  async function previewEventPackage (file: Blob, options: PackageImportOptions) {
    return (await axios({ headers: { 'Content-Type': 'application/zip' }, url: `${serverBaseUrl}/api/packages/preview?${packageQuery(options)}`, method: 'POST', data: file })).data as PackageImportPreview
  }

  async function importEventPackage (file: Blob, options: PackageImportOptions) {
    return (await axios({ headers: { 'Content-Type': 'application/zip' }, url: `${serverBaseUrl}/api/packages/import?${packageQuery(options)}`, method: 'POST', data: file })).data as PackageImportResult
  }

  async function getRegistration (tournamentId: string) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/registrations/${tournamentId}`, method: 'GET' })).data as RegistrationState
  }

  // the file as it is (json or zip): the server tells them apart
  const fileHeaders = { 'Content-Type': 'application/octet-stream' }

  async function previewRegistration (tournamentId: string, file: Blob) {
    return (await axios({ headers: fileHeaders, url: `${serverBaseUrl}/api/registrations/${tournamentId}/preview`, method: 'POST', data: file })).data as RegistrationPreview
  }

  async function readRegistration (tournamentId: string, file: Blob) {
    return (await axios({ headers: fileHeaders, url: `${serverBaseUrl}/api/registrations/${tournamentId}/read`, method: 'POST', data: file })).data as { applied: boolean, preview: RegistrationPreview }
  }

  async function saveRegistrationMapping (tournamentId: string, groups: RegistrationGroupMapping[]) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/registrations/${tournamentId}/mapping`, method: 'PUT', data: { groups } })).data as RegistrationState
  }

  async function assignStartNumbers (tournamentId: string, renumber: boolean) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/registrations/${tournamentId}/start-numbers${renumber ? '?renumber=true' : ''}`, method: 'POST' })).data as RegistrationState
  }

  async function attachRegistrationMusic (tournamentId: string) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/registrations/${tournamentId}/music`, method: 'POST' })).data as { attached: number }
  }

  function getRegistrationCsvUrl (tournamentId: string, list: 'plan-template' | 'participants' | 'judges') {
    return `${serverBaseUrl}/api/registrations/${tournamentId}/${list}.csv`
  }

  async function getSchedule (tournamentId: string) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/registrations/${tournamentId}/schedule`, method: 'GET' })).data as ScheduleState | null
  }

  async function suggestSchedule (tournamentId: string, settings: ScheduleSettings, mode: 'all' | 'open', apply: boolean) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/registrations/${tournamentId}/schedule/${apply ? 'apply' : 'preview'}`, method: 'POST', data: { settings, mode } })).data as ScheduleResult
  }

  async function getJudging (tournamentId: string) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/registrations/${tournamentId}/judging`, method: 'GET' })).data as JudgingState | null
  }

  async function suggestJudging (tournamentId: string, settings: JudgingSettings, panels: PanelSeat[][], apply: boolean) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/registrations/${tournamentId}/judging/${apply ? 'apply' : 'preview'}`, method: 'POST', data: { settings, panels } })).data as JudgingResult
  }

  async function getSnapshotStatus () {
    return (await axios({ headers, url: `${serverBaseUrl}/api/snapshots`, method: 'GET' })).data as SnapshotStatus
  }

  async function createSnapshot (force = false) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/snapshots${force ? '?force=true' : ''}`, method: 'POST' })).data as SnapshotRun
  }

  function getSnapshotDownloadUrl () {
    return `${serverBaseUrl}/api/snapshots/download`
  }

  function getSnapshotFileUrl (name: string) {
    return `${serverBaseUrl}/api/snapshots/files/${encodeURIComponent(name)}`
  }

  // by hand, with a confirmation on the page: the snapshot replaces the data whatever was done here since the last one
  async function restoreSnapshot (file: Blob) {
    return (await axios({ headers: { 'Content-Type': 'application/zip' }, url: `${serverBaseUrl}/api/snapshots/restore?force=true`, method: 'POST', data: file })).data as SnapshotRestored
  }

  function getEventPackageUrl (tournamentId: string, sound: boolean) {
    return `${serverBaseUrl}/api/tournaments/${tournamentId}/package${sound ? '?sound=true' : ''}`
  }

  function getPlanExportUrl (tournamentId: string) {
    return `${serverBaseUrl}/api/tournaments/${tournamentId}/plan/export`
  }

  async function previewDefinitions (rulesetId: string, files: string[]) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/definitions/preview`, method: 'POST', data: { files } })).data as DefinitionsPreview
  }

  async function applyDefinitions (rulesetId: string, files: string[]) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/definitions/apply`, method: 'POST', data: { files } })).data as { applied: boolean, preview: DefinitionsPreview }
  }

  function getDefinitionsExportUrl (rulesetId: string, file: string) {
    return `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/definitions/${file}`
  }

  async function runRulesetTests (rulesetId: string, text: string) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/tests`, method: 'POST', data: { text } })).data as RulesetTestRun
  }

  function getRulesetTestTemplateUrl (rulesetId: string) {
    return `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/tests/template`
  }

  async function getReportDefinitions (rulesetId: string) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/report-definitions`, method: 'GET' })).data as ReportDefinitionsInfo | null
  }

  function getReportDefinitionsExportUrl (rulesetId: string) {
    return `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/report-definitions?download=true`
  }

  async function previewReportDefinitions (rulesetId: string, definitions: unknown) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/report-definitions/preview`, method: 'POST', data: definitions })).data as ReportDefinitionsPreview
  }

  async function saveReportDefinitions (rulesetId: string, definitions: unknown) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/judging/rulesets/${rulesetId}/report-definitions`, method: 'PUT', data: definitions })).data as { applied: boolean, preview: ReportDefinitionsPreview }
  }

  async function listRulesets () {
    return (await axios({ headers, url: `${serverBaseUrl}/api/judging/rulesets`, method: 'GET' })).data as Ruleset[]
  }

  async function updateRuleset (id: string, ruleset: { rulesetName?: string, rulesetVersion?: string, organiserId?: string | null, current?: boolean }) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/judging/rulesets/${id}`, method: 'PUT', data: ruleset })).data as Ruleset | null
  }

  async function setTournamentRuleset (tournamentId: string, rulesetId: string) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/tournaments/${tournamentId}/ruleset`, method: 'PUT', data: { rulesetId } })).data as Tournament | null
  }

  async function listOrganisations () {
    return (await axios({ headers, url: `${serverBaseUrl}/api/people/organisations`, method: 'GET' })).data as Organisation[]
  }

  async function addOrganisation (organisationName: string, organisationKind: OrganisationKind) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/people/organisations`, method: 'POST', data: { organisationName, organisationKind } })).data as Organisation
  }

  async function setTournamentOrganisations (tournamentId: string, organisations: { organiserId?: string | null, hostId?: string | null }) {
    return (await axios({ headers, url: `${serverBaseUrl}/api/tournaments/${tournamentId}/organisations`, method: 'PUT', data: organisations })).data as Tournament | null
  }

  async function removeRecord (id: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/records/${id}`,
        method: 'DELETE'
      })
    ).data as boolean
  }

  async function sendJudgeState (tournamentId: string, input: LiveJudgeInput) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/state`,
        method: 'POST',
        data: input,
        timeout: 4000
      })
    ).data as { ok: boolean, rev?: string, error?: string }
  }

  async function listLiveDisplays (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/displays`,
        method: 'GET'
      })
    ).data as LiveDisplayConfig[]
  }

  async function saveLiveDisplays (tournamentId: string, displays: LiveDisplayConfig[]) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/displays`,
        method: 'PUT',
        data: displays
      })
    ).data as LiveDisplayConfig[]
  }

  async function listLiveScreens (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/screens`,
        method: 'GET'
      })
    ).data as LiveScreenSetting[]
  }

  async function saveLiveScreens (tournamentId: string, screens: { [judgingRuleId: string]: string }) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/screens`,
        method: 'PUT',
        data: screens
      })
    ).data as LiveScreenSetting[]
  }

  async function getSlotSound (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/sounds/tournaments/${tournamentId}/slot`,
        method: 'GET'
      })
    ).data as SlotSound | null
  }

  async function listMusic (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/sounds/tournaments/${tournamentId}/music`,
        method: 'GET'
      })
    ).data as PerformanceMusic[]
  }

  // the file itself is the request body
  async function uploadMusic (tournamentId: string, performanceId: string, file: File) {
    return (
      await axios({
        headers: { 'Content-Type': 'application/octet-stream' },
        url: `${serverBaseUrl}/api/sounds/tournaments/${tournamentId}/music/${performanceId}?name=${encodeURIComponent(file.name)}`,
        method: 'PUT',
        data: file
      })
    ).data as { file: string }
  }

  async function removeMusic (tournamentId: string, performanceId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/sounds/tournaments/${tournamentId}/music/${performanceId}`,
        method: 'DELETE'
      })
    ).data as boolean
  }

  function getSoundUrl (file: string) {
    return `${serverBaseUrl}/api/sounds/file?path=${encodeURIComponent(file)}`
  }

  async function getRecordJingle () {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/sounds/jingle`,
        method: 'GET'
      })
    ).data as { file: string | null }
  }

  async function uploadRecordJingle (file: File) {
    return (
      await axios({
        headers: { 'Content-Type': 'application/octet-stream' },
        url: `${serverBaseUrl}/api/sounds/jingle?name=${encodeURIComponent(file.name)}`,
        method: 'PUT',
        data: file
      })
    ).data as { file: string }
  }

  async function getSoundLibrary () {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/sounds/library`,
        method: 'GET'
      })
    ).data as SoundLibrary
  }

  async function uploadJingle (file: File) {
    return (
      await axios({
        headers: { 'Content-Type': 'application/octet-stream' },
        url: `${serverBaseUrl}/api/sounds/jingles?name=${encodeURIComponent(file.name)}`,
        method: 'PUT',
        data: file
      })
    ).data as { file: string }
  }

  async function removeJingle (file: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/sounds/jingles?path=${encodeURIComponent(file)}`,
        method: 'DELETE'
      })
    ).data as boolean
  }

  async function reportPlayback (tournamentId: string, device: string, playback: Omit<LivePlayback, 'device' | 'reportedAt'> | null) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/playback`,
        method: 'POST',
        data: { device, playback }
      })
    ).data as { ok: boolean }
  }

  async function sendSoundCommand (tournamentId: string, command: Omit<LiveSoundCommand, 'id' | 'at'>) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/sound`,
        method: 'POST',
        data: command
      })
    ).data as { command: LiveSoundCommand, desks: number }
  }

  async function removeRecordJingle () {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/sounds/jingle`,
        method: 'DELETE'
      })
    ).data as boolean
  }

  async function startRun (tournamentId: string, trackPositionSeconds: number) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/run`,
        method: 'POST',
        data: { action: 'start', trackPositionSeconds }
      })
    ).data as { run: LiveRun | null, serverTime: number }
  }

  async function stopRun (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/run`,
        method: 'POST',
        data: { action: 'stop' }
      })
    ).data as { stopped: boolean, serverTime: number }
  }

  // show a new record on the public displays (recordKey: key of the new record, "demo" for a made up one)
  async function celebrateRecord (tournamentId: string, recordKey: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/celebrate`,
        method: 'POST',
        data: { recordKey }
      })
    ).data as { celebration: LiveCelebration | null, serverTime: number }
  }

  async function stopCelebration (tournamentId: string) {
    return (
      await axios({
        headers,
        url: `${serverBaseUrl}/api/live/${tournamentId}/celebrate`,
        method: 'POST',
        data: { stop: true }
      })
    ).data as { celebration: null, serverTime: number }
  }

  return {
    serverBaseUrl,
    addClub,
    listClubs,
    getCurrentTournamentName,
    getTournamentQueue,
    setTournamentQueue,
    setTournamentQueueMode,
    moveQueueForward,
    moveQueueBackward,
    addTournament,
    getTournament,
    getTournamentByName,
    listTournaments,
    getTournamentQueueForJudge,
    getLocation,
    listLocations,
    addLocation,
    modifyLocation,
    removeLocation,
    addTournamentAthlete,
    getTournamentAthlete,
    listTournamentAthletes,
    addTournamentJudge,
    getTournamentJudge,
    listTournamentJudges,
    addPerformer,
    getPerformer,
    listPerformer,
    addPerformance,
    getPerformance,
    listPerformances,
    disqualifyPerformance,
    listTournamentPlan,
    getCategory,
    listCategories,
    getCriteria,
    listCriteria,
    getJudgingRule,
    getJudgingRuleByCategoryId,
    addRawPoint,
    getRawPointForJudge,
    getCategoryPoints,
    getCategoryRanks,
    getCombinationRanks,
    calculateAllPoints,
    calculateAllCategoryRanks,
    calculateAllCombinationRanks,
    deleteAllCalculations,
    listRecords,
    listNewRecords,
    confirmNewRecord,
    listRecordLists,
    updateRecordList,
    listOrganisations,
    getManagedPlan,
    previewPlan,
    applyPlan,
    savePlannedPerformance,
    removePlannedPerformance,
    getPlanExportUrl,
    getEventPackageUrl,
    previewEventPackage,
    importEventPackage,
    getRegistration,
    previewRegistration,
    readRegistration,
    saveRegistrationMapping,
    assignStartNumbers,
    attachRegistrationMusic,
    getRegistrationCsvUrl,
    getSchedule,
    suggestSchedule,
    getJudging,
    suggestJudging,
    getSnapshotStatus,
    createSnapshot,
    getSnapshotDownloadUrl,
    getSnapshotFileUrl,
    restoreSnapshot,
    listRulesets,
    previewDefinitions,
    applyDefinitions,
    getDefinitionsExportUrl,
    runRulesetTests,
    getRulesetTestTemplateUrl,
    getReportDefinitions,
    getReportDefinitionsExportUrl,
    previewReportDefinitions,
    saveReportDefinitions,
    updateRuleset,
    setTournamentRuleset,
    addOrganisation,
    setTournamentOrganisations,
    removeRecord,
    sendJudgeState,
    listLiveDisplays,
    saveLiveDisplays,
    listLiveScreens,
    saveLiveScreens,
    getSlotSound,
    listMusic,
    uploadMusic,
    removeMusic,
    getSoundUrl,
    getRecordJingle,
    uploadRecordJingle,
    removeRecordJingle,
    getSoundLibrary,
    uploadJingle,
    removeJingle,
    reportPlayback,
    sendSoundCommand,
    startRun,
    stopRun,
    celebrateRecord,
    stopCelebration
  }
}

export const ApiContext = createContext<Api>({} as Api)

export function getEnvVariables () {
  console.log('ENV', import.meta.env)
  const secure = import.meta.env.SHARED_SERVER_SECURE === 'true'
  const serverAddress = import.meta.env.SHARED_SERVER_ADDRESS || window.location.origin
  return { secure, serverAddress }
}
