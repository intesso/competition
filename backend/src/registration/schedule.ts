// A suggestion for slots and fields, from the starts of the registrations. Plain logic without the database.
//
// The programme of a competition is a list of blocks, in the order the organiser gives them. A block holds the
// starts of some parts (e.g. "Speed Single Rope Relay" of every show and ERSO team, or "Show u12") and says how
// many fields are used at the same time: counted disciplines run on all fields, a show has the hall for itself.
// The starts of a block fill slot after slot. Two teams that share a person never start in the same slot.
import { RegistrationFile } from '../../build/registration'
import { groupsOf, RegistrationMapping, Start, startsOf } from './starts'

export interface BlockItem {
  discipline: string
  ageClass: string | null
  part: string
}

export interface ScheduleBlock {
  title: string
  items: BlockItem[]
  // how many starts are on at the same time
  fieldsPerSlot: number
  // for the timetable; null: not known
  minutesPerSlot: number | null
  // the judges of a start of this block: so many per criteria (PanelSeat, judges.ts); not set: the default
  panel?: { criteriaName: string, judges: number, skill: string | null }[]
}

export interface ScheduleSettings {
  // the names of the fields, in the order they are filled
  fields: string[]
  firstSlot: number
  // "09:20": when the first slot starts; null: no timetable
  startTime: string | null
  blocks: ScheduleBlock[]
}

export interface ScheduledStart extends Start {
  slotNumber: number
  locationName: string
}

export interface ProposedSlot {
  slotNumber: number
  // "09:24"; null: not known
  time: string | null
  block: string
  starts: ScheduledStart[]
}

export interface Proposal {
  slots: ProposedSlot[]
  // "11:45": when the last slot is over; null: not known
  endTime: string | null
  warnings: string[]
}

const itemKey = (item: BlockItem) => `${item.discipline}|${item.ageClass ?? ''}|${item.part}`

// The blocks to start from: a part without music is one block for all its teams, on every field; a part with
// music is a block per discipline and age class, on one field.
export function defaultBlocks (file: RegistrationFile, mapping: RegistrationMapping, fieldCount: number): ScheduleBlock[] {
  const mapped = new Set(startsOf(file, mapping).starts.map(s => s.categoryName))
  const blocks: ScheduleBlock[] = []
  const counted = new Map<string, ScheduleBlock>()
  for (const group of groupsOf(file)) {
    const discipline = file.event.definition.disciplines.find(d => d.key === group.discipline)
    const categories = mapping.groups.find(g => g.discipline === group.discipline && (g.ageClass ?? null) === (group.ageClass ?? null))?.categories ?? {}
    for (const part of discipline?.parts ?? []) {
      if (!categories[part.key] || !mapped.has(categories[part.key])) continue
      const item = { discipline: group.discipline, ageClass: group.ageClass, part: part.key }
      if (part.music) {
        const who = `${discipline?.name ?? group.discipline}${group.ageClass ? ` ${group.ageClass}` : ''}`
        blocks.push({ title: part.name === discipline?.name ? who : `${who}: ${part.name}`, items: [item], fieldsPerSlot: 1, minutesPerSlot: null })
      } else {
        let block = counted.get(part.key)
        if (!block) {
          block = { title: part.name, items: [], fieldsPerSlot: Math.max(1, fieldCount), minutesPerSlot: null }
          counted.set(part.key, block)
          blocks.push(block)
        }
        block.items.push(item)
      }
    }
  }
  return blocks
}

// The blocks as the organiser arranged them, fitted to the registrations of now: what is not registered any more
// is dropped, what is new is added at the end as the blocks it would be by default.
export function fitBlocks (stored: ScheduleBlock[] | undefined, defaults: ScheduleBlock[]): ScheduleBlock[] {
  if (!stored?.length) return defaults
  const current = new Set(defaults.flatMap(b => b.items.map(itemKey)))
  const seen = new Set<string>()
  const blocks: ScheduleBlock[] = []
  for (const block of stored) {
    const items = (block.items ?? []).filter(item => current.has(itemKey(item)) && !seen.has(itemKey(item)))
    for (const item of items) seen.add(itemKey(item))
    if (items.length) blocks.push({ ...block, items })
  }
  for (const block of defaults) {
    const items = block.items.filter(item => !seen.has(itemKey(item)))
    if (items.length) blocks.push({ ...block, items })
  }
  return blocks
}

// What is wrong with the settings; empty: a suggestion can be made.
export function checkSettings (settings: ScheduleSettings): string[] {
  const problems: string[] = []
  const fields = (settings.fields ?? []).map(f => String(f).trim())
  if (!fields.length || fields.some(f => !f)) problems.push('the names of the fields are missing')
  else if (new Set(fields).size !== fields.length) problems.push('a field is named twice')
  if (!Number.isInteger(settings.firstSlot) || settings.firstSlot < 1) problems.push('the first slot is a whole number, 1 or more')
  if (settings.startTime !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(settings.startTime))) problems.push('the start time is a time like 09:20')
  for (const block of settings.blocks ?? []) {
    if (!Number.isInteger(block.fieldsPerSlot) || block.fieldsPerSlot < 1) problems.push(`${block.title}: the number of fields is a whole number, 1 or more`)
    else if (block.fieldsPerSlot > fields.length) problems.push(`${block.title}: ${block.fieldsPerSlot} fields at the same time, but only ${fields.length} are named`)
    if (block.minutesPerSlot !== null && !(typeof block.minutesPerSlot === 'number' && block.minutesPerSlot > 0 && block.minutesPerSlot <= 600)) problems.push(`${block.title}: the minutes per slot are a number above 0`)
  }
  return problems
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(Math.round(minutes) % 60).padStart(2, '0')}`

// Slots and fields for the starts of the registrations.
// include: the starts to place (default: all); the others are taken as placed already.
export function proposeSchedule (file: RegistrationFile, mapping: RegistrationMapping, settings: ScheduleSettings, include: (start: Start) => boolean = () => true): Proposal {
  const warnings: string[] = []
  const { starts, unmapped } = startsOf(file, mapping)
  if (unmapped.length) warnings.push(`without a category, so without a start: ${unmapped.join('; ')}`)
  const teams = new Map(file.clubs.flatMap(club => club.teams.map(team => [team.id, team] as const)))
  const disciplineOrder = new Map(file.event.definition.disciplines.map((d, i) => [d.key, i]))
  const ageOrder = new Map(file.event.definition.ageClasses.map((c, i) => [c.name, i]))
  const members = (teamId: string) => teams.get(teamId)?.memberIds ?? []
  const order = (start: Start) => {
    const team = teams.get(start.teamId)
    return [disciplineOrder.get(team?.discipline ?? '') ?? 99, ageOrder.get(team?.ageClass ?? '') ?? 99, start.performerNumber ?? 1e9]
  }
  const byOrder = (a: Start, b: Start) => {
    const [x, y] = [order(a), order(b)]
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.performerName.localeCompare(b.performerName)
  }

  const placed = new Set<string>()
  const slots: ProposedSlot[] = []
  let slotNumber = settings.firstSlot
  // minutes since midnight; null as soon as a block does not say how long a slot takes
  let time: number | null = settings.startTime ? parseInt(settings.startTime.slice(0, 2)) * 60 + parseInt(settings.startTime.slice(3, 5)) : null

  for (const block of settings.blocks) {
    const wanted = new Set(block.items.map(itemKey))
    const pending = starts
      .filter(start => include(start) && wanted.has(itemKey({ discipline: teams.get(start.teamId)?.discipline ?? '', ageClass: teams.get(start.teamId)?.ageClass ?? null, part: start.part })))
      .sort(byOrder)
    for (const start of pending) placed.add(start.performanceName)
    const fieldsPerSlot = Math.min(block.fieldsPerSlot, settings.fields.length)
    while (pending.length) {
      const slot: ProposedSlot = { slotNumber, time: time === null ? null : clock(time), block: block.title, starts: [] }
      const busy = new Set<string>()
      const teamsInSlot = new Set<string>()
      for (let i = 0; i < pending.length && slot.starts.length < fieldsPerSlot;) {
        const start = pending[i]
        // a person, or a team, is on one field at a time
        if (teamsInSlot.has(start.teamId) || members(start.teamId).some(id => busy.has(id))) {
          i++
          continue
        }
        pending.splice(i, 1)
        teamsInSlot.add(start.teamId)
        for (const id of members(start.teamId)) busy.add(id)
        slot.starts.push({ ...start, slotNumber, locationName: settings.fields[slot.starts.length] })
      }
      slots.push(slot)
      slotNumber++
      time = time === null || block.minutesPerSlot === null ? null : time + block.minutesPerSlot
    }
  }
  const left = starts.filter(start => include(start) && !placed.has(start.performanceName))
  if (left.length) warnings.push(`${left.length} starts are in no block and stay without a slot (e.g. ${left[0].performanceName})`)
  return { slots, endTime: time === null || !slots.length ? null : clock(time), warnings }
}
