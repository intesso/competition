// From the registrations of the clubs (the file of the portal, shared/registration.ts) to the start list of a
// tournament. Plain logic without the database.
//
// A registered team starts once per part of its discipline (a show team: two speed relays and its show). Which
// category of the ruleset a part is, per age class, is the mapping the organiser sets once per tournament. From
// teams and mapping follow the starts; a start becomes a performance of the plan when it gets a slot and a field.
import { Discipline, EventDefinition, RegistrationFile } from '../../build/registration'
import { toCsv } from '../lib/csv'
import { PLAN_COLUMNS, PlannedPerformance } from '../tournament/plan'

// the teams of one discipline and age class: they start in the same categories and are numbered together
export interface GroupMapping {
  discipline: string
  ageClass: string | null
  // part of the discipline -> name of the category of the ruleset; a part without one is not judged here
  categories: { [partKey: string]: string }
  // the start number of the first team of the group, the others follow; null: the group is not numbered
  firstNumber: number | null
}

export interface RegistrationMapping {
  groups: GroupMapping[]
  // team (its id in the portal) -> start number
  numbers: { [teamId: string]: number }
  // how the organiser arranged the programme, for the suggestion of slots and fields (ScheduleSettings, schedule.ts)
  schedule?: unknown
  // how many judge devices there are and how long a judge gets ready (JudgingSettings, judges.ts)
  judging?: unknown
}

export interface CategoryInfo {
  categoryName: string
  group?: string | null
}

export interface TeamEntry {
  teamId: string
  clubName: string
  teamName: string
  // the name the team has in the plan: unique in the tournament
  performerName: string
  discipline: string
  ageClass: string | null
  number: number | null
  members: string[]
}

export interface Start {
  teamId: string
  part: string
  partName: string
  categoryName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  performanceName: string
  // the music file of the team for this part (in the folder of the registration); null: none
  music: string | null
}

const groupKey = (discipline: string, ageClass: string | null) => `${discipline}|${ageClass ?? ''}`
export const findGroup = (mapping: RegistrationMapping, discipline: string, ageClass: string | null) => mapping.groups.find(g => groupKey(g.discipline, g.ageClass) === groupKey(discipline, ageClass))

// The groups of a registration in the order of the definition, with how many teams each has.
export function groupsOf (file: RegistrationFile): { discipline: string, ageClass: string | null, teams: number }[] {
  const counts = new Map<string, number>()
  for (const club of file.clubs) for (const team of club.teams) counts.set(groupKey(team.discipline, team.ageClass), (counts.get(groupKey(team.discipline, team.ageClass)) ?? 0) + 1)
  const groups: { discipline: string, ageClass: string | null, teams: number }[] = []
  for (const discipline of file.event.definition.disciplines) {
    const classes: (string | null)[] = discipline.ageClasses ? file.event.definition.ageClasses.map(c => c.name) : [null]
    for (const ageClass of classes) {
      const teams = counts.get(groupKey(discipline.key, ageClass)) ?? 0
      if (teams) groups.push({ discipline: discipline.key, ageClass, teams })
    }
  }
  return groups
}

// ---------- suggesting categories ----------

// "team-u12-teamShow-speed-doubleDutchRelay" -> team, u12, team, show, speed, double, dutch, relay
const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9äöü]+/).filter(Boolean)

// The words of a name a token stands for: the word itself, or words that follow each other and whose initials
// are the token ("dd": double dutch). Empty: the token is not in the name.
function covered (token: string, nameWords: string[]): string[] {
  if (nameWords.includes(token)) return [token]
  for (let i = 0; i + token.length <= nameWords.length; i++) {
    const run = nameWords.slice(i, i + token.length)
    if (token.length > 1 && run.map(w => w[0]).join('') === token) return run
  }
  return []
}

// The category a part of a discipline most likely is, by the words of its name; null: none or several fit.
// It only saves clicking: the organiser sees and confirms every suggestion.
export function suggestCategory (discipline: Discipline, partKey: string, ageClass: string | null, categories: CategoryInfo[]): string | null {
  const tokens = [...new Set([...words(discipline.key), ...words(partKey)])]
  const age = (ageClass ?? '').toLowerCase()
  const candidates = categories.filter(c => ageClass === null || (c.group ?? '').toLowerCase() === age || words(c.categoryName).includes(age))
  const scored = candidates.map((c) => {
    const nameWords = words(c.categoryName)
    const explained = new Set<string>(age ? [age] : [])
    let hits = 0
    for (const token of tokens) {
      const found = covered(token, nameWords)
      if (found.length) hits++
      for (const word of found) explained.add(word)
    }
    // words of the name that no token explains: the fewer, the closer the name is to what was asked for
    return { categoryName: c.categoryName, hits, unexplained: new Set(nameWords.filter(w => !explained.has(w))).size }
  }).filter(s => s.hits > 0).sort((a, b) => b.hits - a.hits || a.unexplained - b.unexplained)
  if (!scored.length) return null
  if (scored.length > 1 && scored[1].hits === scored[0].hits && scored[1].unexplained === scored[0].unexplained) return null
  return scored[0].categoryName
}

// The mapping for a registration: what is stored is kept, groups that are new get suggestions.
export function completeMapping (file: RegistrationFile, stored: RegistrationMapping | null, categories: CategoryInfo[]): RegistrationMapping {
  const mapping: RegistrationMapping = { groups: [], numbers: { ...(stored?.numbers ?? {}) }, schedule: stored?.schedule, judging: stored?.judging }
  for (const { discipline: key, ageClass } of groupsOf(file)) {
    const known = stored ? findGroup(stored, key, ageClass) : undefined
    if (known) {
      mapping.groups.push(known)
      continue
    }
    const discipline = file.event.definition.disciplines.find(d => d.key === key) as Discipline
    const suggested: { [partKey: string]: string } = {}
    for (const part of discipline.parts) {
      const categoryName = suggestCategory(discipline, part.key, ageClass, categories)
      if (categoryName) suggested[part.key] = categoryName
    }
    mapping.groups.push({ discipline: key, ageClass, categories: suggested, firstNumber: null })
  }
  // groups without teams in this file are kept: the teams may come back with the next file
  for (const group of stored?.groups ?? []) if (!findGroup(mapping, group.discipline, group.ageClass)) mapping.groups.push(group)
  return mapping
}

// What is wrong with a mapping; empty: it can be stored.
export function checkMapping (definition: EventDefinition, groups: GroupMapping[], categoryNames: string[]): string[] {
  const problems: string[] = []
  const used = new Map<string, string>()
  for (const group of groups) {
    const where = `${group.discipline}${group.ageClass ? ` ${group.ageClass}` : ''}`
    const discipline = definition.disciplines.find(d => d.key === group.discipline)
    if (!discipline) {
      problems.push(`${where}: the competition has no discipline "${group.discipline}"`)
      continue
    }
    if (group.firstNumber !== null && !(Number.isInteger(group.firstNumber) && group.firstNumber >= 1)) problems.push(`${where}: the first start number is a whole number, 1 or more`)
    for (const [partKey, categoryName] of Object.entries(group.categories ?? {})) {
      if (!discipline.parts.some(p => p.key === partKey)) problems.push(`${where}: the discipline has no part "${partKey}"`)
      else if (!categoryNames.includes(categoryName)) problems.push(`${where}, ${partKey}: the ruleset of the tournament has no category "${categoryName}"`)
      else {
        // two parts in one category would be two starts of a team in it
        const other = used.get(`${where}|${categoryName}`)
        if (other) problems.push(`${where}: ${other} and ${partKey} are both "${categoryName}"`)
        used.set(`${where}|${categoryName}`, partKey)
      }
    }
  }
  return problems
}

// ---------- teams and starts ----------

export function teamsOf (file: RegistrationFile, mapping: RegistrationMapping): TeamEntry[] {
  const all = file.clubs.flatMap(club => club.teams.map(team => ({ club, team })))
  const count = new Map<string, number>()
  for (const { team } of all) count.set(team.teamName.trim().toLowerCase(), (count.get(team.teamName.trim().toLowerCase()) ?? 0) + 1)
  return all.map(({ club, team }) => {
    const disciplineName = file.event.definition.disciplines.find(d => d.key === team.discipline)?.name ?? team.discipline
    // a name that two teams have (in two disciplines) is told apart by the discipline
    const twice = (count.get(team.teamName.trim().toLowerCase()) ?? 0) > 1
    return {
      teamId: team.id,
      clubName: club.clubName,
      teamName: team.teamName,
      performerName: twice ? `${team.teamName.trim()} (${disciplineName})` : team.teamName.trim(),
      discipline: team.discipline,
      ageClass: team.ageClass,
      number: mapping.numbers[team.id] ?? null,
      members: team.memberIds.map((id) => {
        const person = club.persons.find(p => p.id === id)
        return person ? `${person.firstName} ${person.lastName}` : '?'
      })
    }
  })
}

// The starts that follow from the teams and the mapping, and the groups and parts that are not mapped.
export function startsOf (file: RegistrationFile, mapping: RegistrationMapping): { starts: Start[], unmapped: string[] } {
  const starts: Start[] = []
  const unmapped = new Set<string>()
  const music = new Map(file.clubs.flatMap(club => club.teams.map(team => [team.id, team.music ?? {}] as const)))
  for (const team of teamsOf(file, mapping)) {
    const discipline = file.event.definition.disciplines.find(d => d.key === team.discipline)
    const group = findGroup(mapping, team.discipline, team.ageClass)
    for (const part of discipline?.parts ?? []) {
      const categoryName = group?.categories?.[part.key]
      if (!categoryName) {
        unmapped.add(`${discipline?.name ?? team.discipline}${team.ageClass ? ` ${team.ageClass}` : ''}: ${part.name}`)
        continue
      }
      starts.push({
        teamId: team.teamId,
        part: part.key,
        partName: part.name,
        categoryName,
        performerName: team.performerName,
        performerNumber: team.number,
        clubName: team.clubName,
        performanceName: `${categoryName}-${team.performerName}`,
        music: music.get(team.teamId)?.[part.key] ?? null
      })
    }
  }
  return { starts, unmapped: [...unmapped] }
}

// ---------- start numbers ----------

// Teams of a group in the order they are numbered: the clubs take turns, so that the teams of one club do not
// start next to each other.
function takeTurns (teams: TeamEntry[]): TeamEntry[] {
  const byClub = new Map<string, TeamEntry[]>()
  for (const team of [...teams].sort((a, b) => a.clubName.localeCompare(b.clubName) || a.teamName.localeCompare(b.teamName))) {
    byClub.set(team.clubName, [...(byClub.get(team.clubName) ?? []), team])
  }
  const queues = [...byClub.values()]
  const ordered: TeamEntry[] = []
  while (queues.some(q => q.length)) for (const queue of queues) if (queue.length) ordered.push(queue.shift() as TeamEntry)
  return ordered
}

// Start numbers for the teams of the groups that have a first number. A team keeps the number it has (the lists
// that are printed stay right); a new team gets the next free number of its group. The number of a team that
// withdrew is not given to another team, and the team gets it back if it comes back. renumber: every team anew.
export function assignNumbers (file: RegistrationFile, mapping: RegistrationMapping, renumber = false): { [teamId: string]: number } {
  const teams = teamsOf(file, mapping)
  const numbers: { [teamId: string]: number } = renumber ? {} : { ...mapping.numbers }
  const taken = new Set(Object.values(numbers))
  for (const group of mapping.groups) {
    if (group.firstNumber === null) continue
    let next = group.firstNumber
    for (const team of takeTurns(teams.filter(t => t.discipline === group.discipline && (t.ageClass ?? null) === (group.ageClass ?? null) && numbers[t.teamId] === undefined))) {
      while (taken.has(next)) next++
      numbers[team.teamId] = next
      taken.add(next)
    }
  }
  return numbers
}

// ---------- starts and the plan ----------

export interface PlanComparison {
  // starts that have a slot and a field
  scheduled: (Start & { slotNumber: number, locationName: string, performanceId?: string })[]
  // starts that are not in the plan yet
  unscheduled: Start[]
  // performances of the plan nobody is registered for (a team that withdrew, or a plan made by hand)
  notRegistered: { performanceName: string, performerName: string, categoryName: string, slotNumber: number }[]
}

const startKey = (performerName: string, categoryName: string) => `${performerName.trim().toLowerCase()}|${categoryName}`

export function compareWithPlan (starts: Start[], plan: (PlannedPerformance & { performanceId?: string })[]): PlanComparison {
  const planned = new Map(plan.map(p => [startKey(p.performerName, p.categoryName), p]))
  const registered = new Set(starts.map(s => startKey(s.performerName, s.categoryName)))
  const comparison: PlanComparison = { scheduled: [], unscheduled: [], notRegistered: [] }
  for (const start of starts) {
    const performance = planned.get(startKey(start.performerName, start.categoryName))
    if (performance) comparison.scheduled.push({ ...start, slotNumber: performance.slotNumber, locationName: performance.locationName, performanceId: performance.performanceId })
    else comparison.unscheduled.push(start)
  }
  for (const p of plan) {
    if (!registered.has(startKey(p.performerName, p.categoryName))) comparison.notRegistered.push({ performanceName: p.performanceName, performerName: p.performerName, categoryName: p.categoryName, slotNumber: p.slotNumber })
  }
  return comparison
}

// The starts as a plan file to fill in (in a spreadsheet): what is planned with its slot, field and judges, the
// starts that are not planned yet with these columns empty. Read back under "Turnier Plan verwalten".
export function planTemplateCsv (tournamentName: string, starts: Start[], plan: PlannedPerformance[]): string {
  const planned = new Map(plan.map(p => [startKey(p.performerName, p.categoryName), p]))
  const rows: unknown[][] = []
  const sorted = [...starts].sort((a, b) => a.categoryName.localeCompare(b.categoryName) || (a.performerNumber ?? 1e9) - (b.performerNumber ?? 1e9) || a.performerName.localeCompare(b.performerName))
  for (const start of sorted) {
    const performance = planned.get(startKey(start.performerName, start.categoryName))
    const number = start.performerNumber ?? performance?.performerNumber ?? ''
    if (!performance) {
      rows.push([tournamentName, '', '', start.categoryName, start.performerName, number, start.clubName, start.performanceName, '', '', ''])
      continue
    }
    const judges = performance.judges.length ? performance.judges : [null]
    for (const judge of judges) {
      rows.push([tournamentName, performance.slotNumber, performance.locationName, start.categoryName, start.performerName, number, start.clubName, performance.performanceName, judge?.judgeId ?? '', judge?.judgeName ?? '', judge?.criteriaName ?? ''])
    }
  }
  return toCsv([...PLAN_COLUMNS], rows)
}
