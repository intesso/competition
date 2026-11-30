import { EventDefinition, RegisteredJudge } from '../../build/registration'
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

export interface IRegistrationContext {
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
