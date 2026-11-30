// The plan of a tournament as it is managed: read from a csv file or changed in the administration.
// Everything here is plain logic without the database: grouping the rows of a file into performances,
// checking them, and comparing them with the plan that is stored.
//
// A file has one row per performance, judge device and criteria (the format of the Excel/csv plan):
//   tournamentName, slotNumber, locationName, categoryName, performerName, performerNumber, clubName,
//   performanceName, judgeDevice, judgeName, criteriaName
import { PerformanceJudge, TournamentPlan } from './interfaces'

export const PLAN_COLUMNS = [
  'tournamentName', 'slotNumber', 'locationName', 'categoryName', 'performerName', 'performerNumber', 'clubName',
  'performanceName', 'judgeDevice', 'judgeName', 'criteriaName'
] as const

// one performance of a plan with the judges that are planned for it
export interface PlannedPerformance {
  performanceName: string
  slotNumber: number
  locationName: string
  categoryName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  judges: PerformanceJudge[]
}

// a performance that is stored, with what is needed to compare and to protect it
export interface StoredPerformance extends PlannedPerformance {
  performanceId: string
  // judges have entered something for it
  judged: boolean
}

export interface PlanChange {
  performanceName: string
  performanceId: string
  judged: boolean
  // what is different: field -> stored value and new value
  changes: { field: string, from: string, to: string }[]
  // the category changes and there are judgements: they belong to criteria of the old category
  losesJudgements: boolean
}

export interface PlanPreview {
  // why the plan cannot be applied; empty: it can
  errors: string[]
  added: PlannedPerformance[]
  changed: PlanChange[]
  // stored performances the plan does not hold
  removed: StoredPerformance[]
  unchanged: number
  // performances whose judgements would be deleted when the plan is applied
  losingJudgements: string[]
  // rows of the file without slot and field: starts that are not planned yet. They are left out.
  unscheduled?: string[]
}

const text = (value: unknown) => (value === null || value === undefined ? '' : String(value).trim())

function wholeNumber (value: unknown): number | null {
  const s = text(value)
  if (!/^\d+$/.test(s)) return null
  return parseInt(s, 10)
}

// The rows of a plan file as performances, and what is wrong with the rows.
// A row without slot and field is a start that is not planned yet (the plan to fill in that comes from the
// registrations has such rows): it is no performance and no error.
export function groupPlanRows (rows: Partial<TournamentPlan>[]): { performances: PlannedPerformance[], errors: string[], unscheduled: string[] } {
  const errors: string[] = []
  const byName = new Map<string, PlannedPerformance>()
  const unscheduled = new Set<string>()
  rows.forEach((row, i) => {
    const line = `row ${i + 2}`
    const performanceName = text(row.performanceName)
    if (!performanceName) {
      errors.push(`${line}: performanceName is missing`)
      return
    }
    if (!text(row.slotNumber) && !text(row.locationName) && !byName.has(performanceName)) {
      unscheduled.add(performanceName)
      return
    }
    const slotNumber = wholeNumber(row.slotNumber)
    const planned: PlannedPerformance = {
      performanceName,
      slotNumber: slotNumber ?? 0,
      locationName: text(row.locationName),
      categoryName: text(row.categoryName),
      performerName: text(row.performerName),
      performerNumber: wholeNumber(row.performerNumber),
      clubName: text(row.clubName),
      judges: []
    }
    let performance = byName.get(performanceName)
    if (!performance) {
      if (slotNumber === null) errors.push(`${line} (${performanceName}): slotNumber "${text(row.slotNumber)}" is not a number`)
      for (const field of ['locationName', 'categoryName', 'performerName', 'clubName'] as const) {
        if (!planned[field]) errors.push(`${line} (${performanceName}): ${field} is missing`)
      }
      if (text(row.performerNumber) && planned.performerNumber === null) errors.push(`${line} (${performanceName}): performerNumber "${text(row.performerNumber)}" is not a number`)
      performance = planned
      byName.set(performanceName, performance)
    } else {
      // the rows of one performance say the same about it
      for (const field of ['slotNumber', 'locationName', 'categoryName', 'performerName', 'clubName'] as const) {
        if (String(planned[field]) !== String(performance[field])) {
          errors.push(`${line} (${performanceName}): ${field} "${planned[field]}" differs from "${performance[field]}" in an earlier row of this performance`)
        }
      }
    }
    const judgeId = text(row.judgeDevice)
    if (judgeId) {
      const criteriaName = text(row.criteriaName)
      if (!criteriaName) errors.push(`${line} (${performanceName}): criteriaName is missing for judge device ${judgeId}`)
      if (performance.judges.some(j => j.judgeId === judgeId && j.criteriaName === criteriaName)) {
        errors.push(`${line} (${performanceName}): judge device ${judgeId} is planned twice for ${criteriaName}`)
      } else {
        performance.judges.push({ judgeId, judgeName: text(row.judgeName), criteriaName })
      }
    }
  })
  const performances = [...byName.values()]
  // one field holds one performance per slot
  const places = new Map<string, string>()
  for (const p of performances) {
    const place = `${p.slotNumber}|${p.locationName}`
    const other = places.get(place)
    if (other && p.locationName) errors.push(`slot ${p.slotNumber}, ${p.locationName}: "${p.performanceName}" and "${other}" are planned on the same field`)
    places.set(place, p.performanceName)
  }
  return { performances, errors, unscheduled: [...unscheduled] }
}

const judgeKey = (j: PerformanceJudge) => `${j.judgeId}|${j.judgeName}|${j.criteriaName}`
const judgesText = (judges: PerformanceJudge[]) => [...judges].sort((a, b) => judgeKey(a).localeCompare(judgeKey(b))).map(j => `${j.judgeId} ${j.judgeName} (${j.criteriaName})`).join(', ')

// What applying the planned performances would do to the stored plan.
// removeMissing: stored performances that the plan does not hold are removed (the plan is the whole plan).
// categories: names of the categories of the ruleset the tournament is judged by.
export function comparePlan (
  stored: StoredPerformance[],
  planned: PlannedPerformance[],
  options: { categories: Set<string>, removeMissing: boolean, errors?: string[] }
): PlanPreview {
  const errors = [...(options.errors ?? [])]
  const storedByName = new Map(stored.map(s => [s.performanceName, s]))
  const plannedNames = new Set(planned.map(p => p.performanceName))
  const preview: PlanPreview = { errors, added: [], changed: [], removed: [], unchanged: 0, losingJudgements: [] }

  for (const category of new Set(planned.map(p => p.categoryName))) {
    if (category && !options.categories.has(category)) errors.push(`the category "${category}" does not exist in the ruleset of the tournament`)
  }

  for (const p of planned) {
    const s = storedByName.get(p.performanceName)
    if (!s) {
      preview.added.push(p)
      continue
    }
    const changes: PlanChange['changes'] = []
    const compare = (field: string, from: unknown, to: unknown) => {
      if (text(from) !== text(to)) changes.push({ field, from: text(from), to: text(to) })
    }
    compare('slotNumber', s.slotNumber, p.slotNumber)
    compare('locationName', s.locationName, p.locationName)
    compare('categoryName', s.categoryName, p.categoryName)
    compare('performerName', s.performerName, p.performerName)
    compare('performerNumber', s.performerNumber, p.performerNumber)
    compare('clubName', s.clubName, p.clubName)
    compare('judges', judgesText(s.judges), judgesText(p.judges))
    if (!changes.length) {
      preview.unchanged++
      continue
    }
    const losesJudgements = s.judged && changes.some(c => c.field === 'categoryName')
    preview.changed.push({ performanceName: p.performanceName, performanceId: s.performanceId, judged: s.judged, changes, losesJudgements })
    if (losesJudgements) preview.losingJudgements.push(p.performanceName)
  }

  if (options.removeMissing) {
    for (const s of stored) {
      if (plannedNames.has(s.performanceName)) continue
      preview.removed.push(s)
      if (s.judged) preview.losingJudgements.push(s.performanceName)
    }
  }

  // after the changes one field still holds one performance per slot
  const places = new Map<string, string>()
  const remaining = [...planned, ...stored.filter(s => !plannedNames.has(s.performanceName) && !options.removeMissing)]
  for (const p of remaining) {
    const place = `${p.slotNumber}|${p.locationName}`
    const other = places.get(place)
    if (other && p.locationName && !errors.some(e => e.includes(`"${p.performanceName}" and "${other}"`) || e.includes(`"${other}" and "${p.performanceName}"`))) {
      errors.push(`slot ${p.slotNumber}, ${p.locationName}: "${p.performanceName}" and "${other}" are planned on the same field`)
    }
    places.set(place, p.performanceName)
  }
  return preview
}

const csvCell = (value: unknown) => {
  const s = text(value)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// The stored plan in the format of a plan file: one row per performance, judge device and criteria.
export function planToCsv (tournamentName: string, performances: PlannedPerformance[]): string {
  const lines = [PLAN_COLUMNS.join(',')]
  const sorted = [...performances].sort((a, b) => a.slotNumber - b.slotNumber || a.locationName.localeCompare(b.locationName, undefined, { numeric: true }))
  for (const p of sorted) {
    // a performance without judges still is a row
    const judges: (PerformanceJudge | null)[] = p.judges.length ? p.judges : [null]
    for (const j of judges) {
      lines.push([
        tournamentName, p.slotNumber, p.locationName, p.categoryName, p.performerName, p.performerNumber ?? '', p.clubName,
        p.performanceName, j?.judgeId ?? '', j?.judgeName ?? '', j?.criteriaName ?? ''
      ].map(csvCell).join(','))
    }
  }
  return lines.join('\r\n') + '\r\n'
}
