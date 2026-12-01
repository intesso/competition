// A suggestion for the judges of the starts that are planned. Plain logic without the database.
//
// Two things are decided. The devices: a start is judged by a panel, so many judges per criteria, and the fields of
// a slot share the devices in their order (three counters per field: J1-J3 on the first field, J4-J6 on the
// second; a show has every device). The persons: for every slot the registered judges that can do it, are not
// about to start themselves and are not seated already; who sat at a device in the slot before stays there, and
// the rest goes to whoever has judged least, a judge of another club first.
// It is a draft the organiser corrects in the plan, not a roster that weighs every wish.

// so many judges for a criteria of a block, taken from the judges that have the skill (null: any judge)
export interface PanelSeat {
  criteriaName: string
  judges: number
  skill: string | null
}

export interface JudgingSettings {
  // how many judge devices there are (J1, J2, …)
  devices: number
  // a judge who starts in one of the next slots (this many) is not seated: time to get ready
  buffer: number
}

export interface JudgeInfo {
  personId: string
  name: string
  clubName: string
  skills: string[]
  availability: 'half' | 'full' | null
}

export interface StartToJudge {
  performanceName: string
  slotNumber: number
  locationName: string
  clubName: string
  memberIds: string[]
  // the block of the programme it belongs to (index), and the criteria of its category
  block: number
  criteria: string[]
  // judged already: its judges stay as they are
  locked: boolean
}

export interface Seat {
  device: string
  criteriaName: string
  judgeName: string | null
}

export interface JudgeSuggestion {
  // performanceName -> its judges; a start that is locked or in no block is not in it
  seats: { [performanceName: string]: Seat[] }
  load: { name: string, clubName: string, slots: number }[]
  warnings: string[]
}

const norm = (text: string) => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '')

// The panel to start from: three judges per criteria, with the skill whose name says the criteria (if there is one).
export function defaultPanel (criteriaNames: string[], skills: string[], blockTitle = ''): PanelSeat[] {
  const titleWords = norm(blockTitle).split(' ').filter(w => w.length > 2)
  return criteriaNames.map((criteriaName) => {
    const wanted = norm(criteriaName)
    const fitting = skills.filter(skill => norm(skill).split(' ').includes(wanted))
    // several skills name the criteria ("Show Level", "ERSO Level"): the one that also names the block
    const skill = fitting.length === 1 ? fitting[0] : fitting.find(s => norm(s).split(' ').some(w => titleWords.includes(w))) ?? null
    return { criteriaName, judges: 3, skill }
  })
}

export function checkJudging (settings: JudgingSettings, panels: PanelSeat[][], titles: string[]): string[] {
  const problems: string[] = []
  if (!Number.isInteger(settings.devices) || settings.devices < 1 || settings.devices > 200) problems.push('the number of devices is a whole number, 1 or more')
  if (!Number.isInteger(settings.buffer) || settings.buffer < 0 || settings.buffer > 50) problems.push('the slots to get ready are a whole number, 0 or more')
  panels.forEach((panel, i) => {
    for (const seat of panel ?? []) {
      if (!Number.isInteger(seat.judges) || seat.judges < 0 || seat.judges > 50) problems.push(`${titles[i] ?? `block ${i + 1}`}, ${seat.criteriaName}: the number of judges is a whole number, 0 or more`)
    }
  })
  return problems
}

export function suggestJudges (starts: StartToJudge[], panels: PanelSeat[][], titles: string[], judges: JudgeInfo[], settings: JudgingSettings, fields: string[]): JudgeSuggestion {
  const warnings: string[] = []
  const seats: JudgeSuggestion['seats'] = {}
  const load = new Map(judges.map(j => [j.personId, 0]))
  const open = new Map<number, number>()
  const short = new Map<number, number>()

  // when everybody starts: person -> slots
  const ownStarts = new Map<string, number[]>()
  for (const start of starts) for (const id of start.memberIds) ownStarts.set(id, [...(ownStarts.get(id) ?? []), start.slotNumber])
  const slotNumbers = [...new Set(starts.map(s => s.slotNumber))].sort((a, b) => a - b)
  // a judge for half a day is seated in at most half of the slots
  const halfDay = Math.ceil(slotNumbers.length / 2)
  const fieldIndex = (name: string) => (fields.indexOf(name) >= 0 ? fields.indexOf(name) : fields.length)

  // who sat where in the slot before, per block: device -> person
  let previous: { block: number, seated: Map<string, string> } | null = null
  for (const slotNumber of slotNumbers) {
    const inSlot = starts.filter(s => s.slotNumber === slotNumber).sort((a, b) => fieldIndex(a.locationName) - fieldIndex(b.locationName) || a.locationName.localeCompare(b.locationName))
    const seatedNow = new Map<string, string>()
    const taken = new Set<string>()
    const block = inSlot[0].block
    const free = (judge: JudgeInfo) => {
      if (taken.has(judge.personId)) return false
      if (judge.availability === 'half' && (load.get(judge.personId) ?? 0) >= halfDay) return false
      // about to start: now, or within the slots to get ready
      return !(ownStarts.get(judge.personId) ?? []).some(t => t >= slotNumber && t <= slotNumber + settings.buffer)
    }

    // the seats of the slot: every start with the devices of its field
    const places: { start: StartToJudge, device: string, panel: PanelSeat, judge?: JudgeInfo }[] = []
    inSlot.forEach((start, position) => {
      if (start.locked) return
      const panel = panels[start.block]
      if (!panel) return
      // every field of a block has the same number of devices, so a device keeps its field through the block
      const perStart = panel.reduce((sum, seat) => sum + seat.judges, 0)
      let offset = position * perStart
      seats[start.performanceName] = []
      for (const seat of panel) {
        for (let k = 0; k < seat.judges; k++) {
          const number = ++offset
          if (!start.criteria.includes(seat.criteriaName)) continue
          if (number > settings.devices) short.set(start.block, Math.max(short.get(start.block) ?? 0, number))
          else places.push({ start, device: `J${number}`, panel: seat })
        }
      }
    })
    const able = (place: typeof places[number]) => judges.filter(j => (place.panel.skill === null || j.skills.includes(place.panel.skill)) && free(j))
    const seat = (place: typeof places[number], judge: JudgeInfo | undefined) => {
      if (!judge) return
      place.judge = judge
      taken.add(judge.personId)
      seatedNow.set(place.device, judge.personId)
      load.set(judge.personId, (load.get(judge.personId) ?? 0) + 1)
    }
    // first everybody who can stay where they sat in the slot before, then the seats that are left
    if (previous && previous.block === block) {
      for (const place of places) seat(place, able(place).find(j => j.personId === previous?.seated.get(place.device)))
    }
    for (const place of places) {
      if (place.judge) continue
      seat(place, able(place).sort((a, b) =>
        Number(a.clubName === place.start.clubName) - Number(b.clubName === place.start.clubName) ||
        (load.get(a.personId) ?? 0) - (load.get(b.personId) ?? 0) ||
        a.name.localeCompare(b.name))[0])
      if (!place.judge) open.set(place.start.block, (open.get(place.start.block) ?? 0) + 1)
    }
    for (const place of places) seats[place.start.performanceName].push({ device: place.device, criteriaName: place.panel.criteriaName, judgeName: place.judge?.name ?? null })
    previous = { block, seated: seatedNow }
  }

  for (const [block, needed] of short) warnings.push(`${titles[block] ?? `block ${block + 1}`}: its fields need ${needed} devices, there are ${settings.devices}. The judges beyond are missing`)
  for (const [block, count] of open) warnings.push(`${titles[block] ?? `block ${block + 1}`}: ${count} seats have a device and no judge (nobody with the skill is free)`)
  const idle = judges.filter(j => !load.get(j.personId)).map(j => j.name)
  if (idle.length && Object.keys(seats).length) warnings.push(`${idle.length} judges are not used: ${idle.slice(0, 10).join(', ')}${idle.length > 10 ? ' …' : ''}`)
  return {
    seats,
    load: judges.map(j => ({ name: j.name, clubName: j.clubName, slots: load.get(j.personId) ?? 0 })).sort((a, b) => b.slots - a.slots || a.name.localeCompare(b.name)),
    warnings
  }
}
