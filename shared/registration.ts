// The registration of the clubs for one competition: what the portal collects and what the scoring system reads.
// One file without imports, so that the portal (Node, Vite) and the scoring backend (ts-node) can both use it.
//
// What a competition asks for is data of the organiser (EventDefinition), not code: which disciplines there are,
// how large a team is, which of them are split by age, what a team of a discipline shows (its parts) and for
// which of them it brings music, and what a judge can be used for.

// ---------- what a competition asks for ----------

export interface AgeClass {
  // e.g. "u12"
  name: string
  // the age the oldest member may reach in the year of the competition; null: no limit (the oldest class)
  maxAge: number | null
}

// One thing a team of a discipline shows and is judged for: a show team jumps two speed relays and its show.
// In the scoring system a part is one category (per age class), so a team starts once per part.
export interface DisciplinePart {
  // stable short name, e.g. "show" or "speed-dd-relay"
  key: string
  // as the clubs read it, e.g. "Show"
  name: string
  // true: the team brings music for it
  music: boolean
}

export interface Discipline {
  // stable short name, e.g. "show"
  key: string
  // as the clubs read it, e.g. "Show"
  name: string
  minMembers: number
  maxMembers: number
  // true: a team is in an age class
  ageClasses: boolean
  // what a team of this discipline shows; at least one
  parts: DisciplinePart[]
}

export const musicParts = (discipline: Discipline | undefined) => (discipline?.parts ?? []).filter(part => part.music)

export interface EventDefinition {
  // youngest first; the last one has no limit
  ageClasses: AgeClass[]
  disciplines: Discipline[]
  // what a judge can be used for, e.g. "Speed", "Show Level"
  judgeSkills: string[]
}

// ---------- the registration as a file (portal -> scoring system) ----------

export const REGISTRATION_FORMAT = 'competition-registration'
export const REGISTRATION_FORMAT_VERSION = 1

export interface RegisteredPerson {
  // the id of the person in the portal: the same person in several teams has the same id
  id: string
  firstName: string
  lastName: string
  gender: 'f' | 'm' | 'x' | null
  // yyyy-mm-dd
  birthDate: string
  // ISO 3166-1 alpha-2, e.g. "CH"
  nationality: string
  licenceNumber: string | null
}

export interface RegisteredTeam {
  id: string
  teamName: string
  discipline: string
  ageClass: string | null
  memberIds: string[]
  // part of the discipline -> the name of its music file in the folder music/ next to the registration
  music: { [partKey: string]: string }
}

export interface RegisteredJudge {
  personId: string
  skills: string[]
  // "half" or "full" day, null: not said
  availability: 'half' | 'full' | null
  // true: the judge also starts in a team of this competition
  participant: boolean
  remark: string | null
}

export interface RegisteredClub {
  clubName: string
  street: string | null
  zipCode: string | null
  city: string | null
  responsible: { name: string, email: string } | null
  deputy: { name: string, email: string } | null
  // when the club said its registration is complete; null: not yet
  submittedAt: string | null
  persons: RegisteredPerson[]
  teams: RegisteredTeam[]
  judges: RegisteredJudge[]
}

export interface RegistrationFile {
  format: typeof REGISTRATION_FORMAT
  formatVersion: number
  exportedAt: string
  event: { eventName: string, eventDate: string, definition: EventDefinition }
  clubs: RegisteredClub[]
}

// ---------- rules ----------

export const yearOf = (isoDate: string) => parseInt(isoDate.slice(0, 4))

// The age a person reaches in the year of the competition (what the age classes go by: the year of birth).
export function ageInYear (birthDate: string, eventDate: string): number {
  return yearOf(eventDate) - yearOf(birthDate)
}

// The youngest age class a team with these members may start in: the one of its oldest member.
// null: there are no age classes, or no members yet.
export function youngestAgeClass (ageClasses: AgeClass[], eventDate: string, birthDates: string[]): AgeClass | null {
  if (!birthDates.length) return null
  const oldest = Math.max(...birthDates.map(d => ageInYear(d, eventDate)))
  return ageClasses.find(c => c.maxAge === null || oldest <= c.maxAge) ?? null
}

// The years of birth an age class covers in the year of the competition, for showing it ("2015 and younger").
export function birthYears (ageClasses: AgeClass[], eventDate: string, name: string): { from: number | null, to: number | null } | null {
  const index = ageClasses.findIndex(c => c.name === name)
  if (index < 0) return null
  const year = yearOf(eventDate)
  const own = ageClasses[index]
  const younger = index > 0 ? ageClasses[index - 1] : null
  return {
    // born in this year or later
    from: own.maxAge === null ? null : year - own.maxAge,
    // born in this year or earlier (older than the class below)
    to: younger && younger.maxAge !== null ? year - younger.maxAge - 1 : null
  }
}

export interface TeamToCheck {
  id?: string
  teamName: string
  discipline: string
  ageClass: string | null
  members: { id: string, birthDate: string }[]
}

export type TeamProblemCode = 'unknownDiscipline' | 'noName' | 'duplicateMember' | 'tooFewMembers' | 'tooManyMembers' | 'noAgeClasses' | 'ageClassMissing' | 'unknownAgeClass' | 'tooOld'

// code: for a page that tells it in the language of its users; message: for logs and files
export interface TeamProblem {
  code: TeamProblemCode
  message: string
}

// What is wrong with a team; empty: it can start like this.
// A team may start in an older age class than its members need, never in a younger one.
export function checkTeam (definition: EventDefinition, eventDate: string, team: TeamToCheck): TeamProblem[] {
  const problems: TeamProblem[] = []
  const add = (code: TeamProblemCode, message: string) => problems.push({ code, message })
  const discipline = definition.disciplines.find(d => d.key === team.discipline)
  if (!discipline) return [{ code: 'unknownDiscipline', message: `unknown discipline "${team.discipline}"` }]
  if (!team.teamName.trim()) add('noName', 'the team has no name')
  const ids = team.members.map(m => m.id)
  if (new Set(ids).size !== ids.length) add('duplicateMember', 'a person is in the team twice')
  if (team.members.length < discipline.minMembers) add('tooFewMembers', `${discipline.name} needs at least ${discipline.minMembers} members, the team has ${team.members.length}`)
  if (team.members.length > discipline.maxMembers) add('tooManyMembers', `${discipline.name} allows at most ${discipline.maxMembers} members, the team has ${team.members.length}`)
  if (!discipline.ageClasses) {
    if (team.ageClass) add('noAgeClasses', `${discipline.name} has no age classes`)
    return problems
  }
  const chosen = definition.ageClasses.findIndex(c => c.name === team.ageClass)
  if (chosen < 0) {
    if (team.ageClass) add('unknownAgeClass', `unknown age class "${team.ageClass}"`)
    else add('ageClassMissing', 'the age class is missing')
    return problems
  }
  const youngest = youngestAgeClass(definition.ageClasses, eventDate, team.members.map(m => m.birthDate))
  if (youngest && chosen < definition.ageClasses.indexOf(youngest)) {
    add('tooOld', `the oldest member is too old for ${team.ageClass}: the team starts in ${youngest.name} or older`)
  }
  return problems
}

// Persons that are in more than one team of the same discipline (they may start in several disciplines).
export function doubleStarts (teams: TeamToCheck[]): { personId: string, discipline: string, teamNames: string[] }[] {
  const seen = new Map<string, string[]>()
  for (const team of teams) {
    for (const member of team.members) {
      const key = `${team.discipline}|${member.id}`
      seen.set(key, [...(seen.get(key) ?? []), team.teamName])
    }
  }
  return [...seen.entries()].filter(([, names]) => names.length > 1).map(([key, teamNames]) => ({ discipline: key.split('|')[0], personId: key.split('|')[1], teamNames }))
}

// What is wrong with the definition of a competition; empty: it can be used.
export function checkEventDefinition (value: unknown): string[] {
  const problems: string[] = []
  const d = (value ?? {}) as Partial<EventDefinition>
  if (!Array.isArray(d.ageClasses)) problems.push('ageClasses is missing')
  else {
    d.ageClasses.forEach((c, i) => {
      if (!c || typeof c.name !== 'string' || !c.name.trim()) problems.push(`age class ${i + 1}: the name is missing`)
      else if (c.maxAge !== null && !(Number.isInteger(c.maxAge) && c.maxAge >= 0)) problems.push(`age class ${c.name}: maxAge is a whole number or null`)
      else if (i > 0) {
        const before = d.ageClasses?.[i - 1]?.maxAge
        if (before === null || (c.maxAge !== null && typeof before === 'number' && c.maxAge <= before)) problems.push(`age class ${c.name}: the classes go from the youngest to the oldest`)
      }
    })
    if (new Set(d.ageClasses.map(c => c?.name)).size !== d.ageClasses.length) problems.push('an age class is named twice')
  }
  if (!Array.isArray(d.disciplines) || !d.disciplines.length) problems.push('disciplines are missing')
  else {
    for (const x of d.disciplines) {
      const where = `discipline ${x?.key ?? '?'}`
      if (!x || typeof x.key !== 'string' || !/^[a-z0-9-]+$/.test(x.key)) problems.push(`${where}: key is made of a-z, 0-9 and -`)
      else if (typeof x.name !== 'string' || !x.name.trim()) problems.push(`${where}: the name is missing`)
      else if (!Number.isInteger(x.minMembers) || !Number.isInteger(x.maxMembers) || x.minMembers < 1 || x.maxMembers < x.minMembers) problems.push(`${where}: minMembers and maxMembers are whole numbers, 1 or more, min not above max`)
      else if (typeof x.ageClasses !== 'boolean') problems.push(`${where}: ageClasses is true or false`)
      else if (x.ageClasses && !(d.ageClasses ?? []).length) problems.push(`${where}: it is split by age, but there are no age classes`)
      else if (!Array.isArray(x.parts) || !x.parts.length) problems.push(`${where}: parts are missing (what a team shows, at least one)`)
      else {
        for (const part of x.parts) {
          if (!part || typeof part.key !== 'string' || !/^[a-z0-9-]+$/.test(part.key)) problems.push(`${where}: the key of a part is made of a-z, 0-9 and -`)
          else if (typeof part.name !== 'string' || !part.name.trim()) problems.push(`${where}, part ${part.key}: the name is missing`)
          else if (typeof part.music !== 'boolean') problems.push(`${where}, part ${part.key}: music is true or false`)
        }
        if (new Set(x.parts.map(part => part?.key)).size !== x.parts.length) problems.push(`${where}: a part key is used twice`)
      }
    }
    if (new Set(d.disciplines.map(x => x?.key)).size !== d.disciplines.length) problems.push('a discipline key is used twice')
  }
  if (!Array.isArray(d.judgeSkills) || d.judgeSkills.some(s => typeof s !== 'string' || !s.trim())) problems.push('judgeSkills is a list of names')
  return problems
}

// ISO 3166-1 alpha-2 codes, for the nationality of a person
export const COUNTRY_CODES = ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ ' +
  'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ ' +
  'LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' ')

// A definition to start from: a team championship in rope skipping. The numbers are the ones of the organiser.
export const EXAMPLE_EVENT_DEFINITION: EventDefinition = {
  ageClasses: [{ name: 'u12', maxAge: 11 }, { name: 'u15', maxAge: 14 }, { name: 'u21', maxAge: 20 }, { name: 'ü21', maxAge: null }],
  disciplines: [
    {
      key: 'show',
      name: 'Show',
      minMembers: 4,
      maxMembers: 12,
      ageClasses: true,
      parts: [
        { key: 'speed-dd-relay', name: 'Speed Double Dutch Relay', music: false },
        { key: 'speed-sr-relay', name: 'Speed Single Rope Relay', music: false },
        { key: 'show', name: 'Show', music: true }
      ]
    },
    {
      key: 'erso',
      name: 'ERSO',
      minMembers: 4,
      maxMembers: 8,
      ageClasses: false,
      parts: [
        { key: 'speed-dd-relay', name: 'Speed Double Dutch Relay', music: false },
        { key: 'speed-sr-relay', name: 'Speed Single Rope Relay', music: false },
        { key: 'freestyle-sr-pair', name: 'Freestyle Single Rope Pair', music: true },
        { key: 'freestyle-sr-team', name: 'Freestyle Single Rope Team', music: true },
        { key: 'freestyle-dd-single', name: 'Freestyle Double Dutch Single', music: true }
      ]
    },
    { key: 'du-relay', name: 'DU Relay', minMembers: 2, maxMembers: 2, ageClasses: true, parts: [{ key: 'relay', name: 'Double Under Relay', music: false }] }
  ],
  judgeSkills: ['Speed', 'Show Level', 'Show Präsentation', 'ERSO Variation', 'ERSO Level', 'ERSO Präsentation', 'DU Relay']
}
