import { EventDefinition, RegisteredJudge } from '../../build/registration'
import { JudgingSettings, PanelSeat, Seat } from './judges'
import { Proposal, ScheduleSettings } from './schedule'
import { CategoryInfo, GroupMapping, PlanComparison, RegistrationMapping, TeamEntry } from './starts'

// what a registration file holds and what reading it would change; nothing is changed by looking
export interface RegistrationPreview {
  // why the file cannot be read; empty: it can
  errors: string[]
  warnings: string[]
  event: { eventName: string, eventDate: string } | null
  exportedAt: string | null
  clubs: number
  persons: number
  teams: number
  judges: number
  // music files in the zip file / named in the registration
  musicFiles: number
  musicNamed: number
  // teams against the registration that is stored: "Team (Club)"
  added: string[]
  removed: string[]
  changed: string[]
}

export interface RegistrationState {
  tournament: { id: string, tournamentName: string }
  // null: no registration was read for this tournament yet
  registration: {
    importedAt: string
    exportedAt: string
    eventName: string
    eventDate: string
    definition: EventDefinition
    clubs: number
    persons: number
  } | null
  // the categories of the ruleset the tournament is judged by
  categories: CategoryInfo[]
  mapping: RegistrationMapping
  // groups of the registration with the number of teams, in the order of the definition
  groups: { discipline: string, ageClass: string | null, teams: number }[]
  teams: TeamEntry[]
  judges: (RegisteredJudge & { name: string, clubName: string })[]
  // groups and parts that have no category yet: their starts are missing
  unmapped: string[]
  starts: PlanComparison
  music: {
    // starts with music / of them in the plan / of them with the music at their performance
    wanted: number
    scheduled: number
    attached: number
    // music named in the registration whose file is not on this computer
    missing: string[]
  }
}

// ---------- a suggestion for slots and fields ----------

export interface ScheduleState {
  settings: ScheduleSettings
  // starts of the registrations with / without a slot, and how many of the planned ones are judged
  scheduled: number
  unscheduled: number
  judged: number
  lastSlot: number
}

export interface ScheduleInput {
  settings?: Partial<ScheduleSettings>
  // "all": every start anew; "open": only the starts without a slot, after the last slot of the plan
  mode?: 'all' | 'open'
}

export interface ScheduleResult {
  applied: boolean
  mode: 'all' | 'open'
  settings: ScheduleSettings
  proposal: Proposal
  // what the suggestion does to the plan: why it cannot be applied, and how many performances are new or move
  plan: { errors: string[], added: number, changed: number, unchanged: number }
}

// ---------- a suggestion for the judges ----------

// a block of the programme with the judges a start of it gets
export interface JudgingBlock {
  title: string
  // starts of the block that are planned
  starts: number
  panel: PanelSeat[]
}

export interface JudgingState {
  settings: JudgingSettings
  blocks: JudgingBlock[]
  // what the judges of the registrations can be used for
  skills: string[]
  judges: number
  // starts of the registrations that are planned, and how many of them are judged (their judges stay)
  planned: number
  judged: number
}

export interface JudgingInput {
  settings?: Partial<JudgingSettings>
  // per block, in the order of the blocks
  panels?: PanelSeat[][]
}

export interface JudgingResult extends JudgingState {
  applied: boolean
  slots: { slotNumber: number, block: string, starts: { locationName: string, performerName: string, performerNumber: number | null, clubName: string, seats: Seat[] }[] }[]
  load: { name: string, clubName: string, slots: number }[]
  warnings: string[]
  plan: { errors: string[], changed: number, unchanged: number }
}

export interface IRegistrationContext {
  getJudging: (tournamentId: string) => Promise<JudgingState | null>
  suggestJudging: (tournamentId: string, input: JudgingInput, apply: boolean) => Promise<JudgingResult | null>
  getSchedule: (tournamentId: string) => Promise<ScheduleState | null>
  suggestSchedule: (tournamentId: string, input: ScheduleInput, apply: boolean) => Promise<ScheduleResult | null>
  getState: (tournamentId: string) => Promise<RegistrationState | null>
  // file: the registration.json of the portal, or the zip file with it and the music
  preview: (tournamentId: string, file: Buffer) => Promise<RegistrationPreview | null>
  read: (tournamentId: string, file: Buffer) => Promise<{ applied: boolean, preview: RegistrationPreview } | null>
  saveMapping: (tournamentId: string, groups: GroupMapping[]) => Promise<RegistrationState | null>
  assignStartNumbers: (tournamentId: string, renumber: boolean) => Promise<RegistrationState | null>
  // gives the performances of the plan the music of their team; returns how many got one
  attachMusic: (tournamentId: string) => Promise<number>
  planTemplateCsv: (tournamentId: string) => Promise<string | null>
  participantsCsv: (tournamentId: string) => Promise<string | null>
  judgesCsv: (tournamentId: string) => Promise<string | null>
}
