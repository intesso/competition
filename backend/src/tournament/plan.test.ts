import { readCsv } from '../lib/db/csv-import'
import { TournamentPlan } from './interfaces'
import { comparePlan, groupPlanRows, planToCsv, PlannedPerformance, StoredPerformance } from './plan'

const row = (performanceName: string, judgeDevice: string, values: Partial<TournamentPlan> = {}): Partial<TournamentPlan> => ({
  tournamentName: 'Example Cup',
  slotNumber: '1',
  locationName: 'F1',
  categoryName: 'speed-u15',
  performerName: 'Team A',
  performerNumber: '11',
  clubName: 'Example Club',
  performanceName,
  judgeDevice,
  judgeName: `Judge ${judgeDevice}`,
  criteriaName: 'speed',
  ...values
})

const stored = (performanceName: string, values: Partial<StoredPerformance> = {}): StoredPerformance => ({
  performanceId: `id-${performanceName}`,
  judged: false,
  performanceName,
  slotNumber: 1,
  locationName: 'F1',
  categoryName: 'speed-u15',
  performerName: 'Team A',
  performerNumber: 11,
  clubName: 'Example Club',
  judges: [{ judgeId: 'J1', judgeName: 'Judge J1', criteriaName: 'speed' }, { judgeId: 'J2', judgeName: 'Judge J2', criteriaName: 'speed' }],
  ...values
})

const categories = new Set(['speed-u15', 'freestyle-u15'])
const plan = (...rows: Partial<TournamentPlan>[]) => groupPlanRows(rows)

describe('rows of a plan file become performances', () => {
  test('the rows of one performance are its judges', () => {
    const { performances, errors } = plan(row('a', 'J1'), row('a', 'J2'), row('b', 'J3', { locationName: 'F2', performerName: 'Team B', performerNumber: '' }))
    expect(errors).toEqual([])
    expect(performances).toEqual([
      { performanceName: 'a', slotNumber: 1, locationName: 'F1', categoryName: 'speed-u15', performerName: 'Team A', performerNumber: 11, clubName: 'Example Club', judges: [{ judgeId: 'J1', judgeName: 'Judge J1', criteriaName: 'speed' }, { judgeId: 'J2', judgeName: 'Judge J2', criteriaName: 'speed' }] },
      { performanceName: 'b', slotNumber: 1, locationName: 'F2', categoryName: 'speed-u15', performerName: 'Team B', performerNumber: null, clubName: 'Example Club', judges: [{ judgeId: 'J3', judgeName: 'Judge J3', criteriaName: 'speed' }] }
    ])
  })

  test('a row without a judge device is a performance without judges', () => {
    expect(plan(row('a', '', { judgeName: '', criteriaName: '' })).performances[0].judges).toEqual([])
  })

  test('what is wrong with the rows is told with the row of the file', () => {
    expect(plan(row('', 'J1')).errors).toEqual(['row 2: performanceName is missing'])
    expect(plan(row('a', 'J1', { slotNumber: 'x', clubName: ' ' })).errors).toEqual([
      'row 2 (a): slotNumber "x" is not a number',
      'row 2 (a): clubName is missing'
    ])
    expect(plan(row('a', 'J1'), row('a', 'J2', { locationName: 'F2' })).errors).toEqual([
      'row 3 (a): locationName "F2" differs from "F1" in an earlier row of this performance'
    ])
    expect(plan(row('a', 'J1'), row('a', 'J1')).errors).toEqual(['row 3 (a): judge device J1 is planned twice for speed'])
    expect(plan(row('a', 'J1'), row('b', 'J2')).errors).toEqual(['slot 1, F1: "b" and "a" are planned on the same field'])
  })
})

describe('a plan compared with the stored plan', () => {
  const performances = (...rows: Partial<TournamentPlan>[]): PlannedPerformance[] => plan(...rows).performances

  test('new, changed, removed and unchanged performances', () => {
    const preview = comparePlan(
      [stored('same'), stored('moved', { locationName: 'F2' }), stored('gone', { locationName: 'F3' })],
      performances(
        row('same', 'J1'), row('same', 'J2'),
        row('moved', 'J1', { slotNumber: '2', locationName: 'F2' }), row('moved', 'J2', { slotNumber: '2', locationName: 'F2' }),
        row('new', 'J1', { locationName: 'F4' })
      ),
      { categories, removeMissing: true }
    )
    expect(preview.errors).toEqual([])
    expect(preview.unchanged).toBe(1)
    expect(preview.added.map(p => p.performanceName)).toEqual(['new'])
    expect(preview.changed).toEqual([{ performanceName: 'moved', performanceId: 'id-moved', judged: false, losesJudgements: false, changes: [{ field: 'slotNumber', from: '1', to: '2' }] }])
    expect(preview.removed.map(p => p.performanceName)).toEqual(['gone'])
    expect(preview.losingJudgements).toEqual([])
  })

  test('a plan that is only a part leaves the others when asked to', () => {
    const preview = comparePlan([stored('a'), stored('b', { locationName: 'F2' })], performances(row('a', 'J1'), row('a', 'J2')), { categories, removeMissing: false })
    expect(preview.removed).toEqual([])
    expect(preview.unchanged).toBe(1)
  })

  test('other judges are a change', () => {
    const preview = comparePlan([stored('a')], performances(row('a', 'J1'), row('a', 'J3')), { categories, removeMissing: true })
    expect(preview.changed[0].changes).toEqual([{ field: 'judges', from: 'J1 Judge J1 (speed), J2 Judge J2 (speed)', to: 'J1 Judge J1 (speed), J3 Judge J3 (speed)' }])
  })

  test('judgements are lost when a judged performance is removed or gets another category, not when it is moved', () => {
    const preview = comparePlan(
      [stored('removed', { judged: true }), stored('other category', { judged: true, locationName: 'F2' }), stored('moved', { judged: true, locationName: 'F3' })],
      performances(
        row('other category', 'J1', { locationName: 'F2', categoryName: 'freestyle-u15' }), row('other category', 'J2', { locationName: 'F2', categoryName: 'freestyle-u15' }),
        row('moved', 'J1', { locationName: 'F4' }), row('moved', 'J2', { locationName: 'F4' })
      ),
      { categories, removeMissing: true }
    )
    expect(preview.losingJudgements.sort()).toEqual(['other category', 'removed'])
    expect(preview.changed.find(c => c.performanceName === 'moved')).toMatchObject({ judged: true, losesJudgements: false })
  })

  test('a category that the ruleset of the tournament does not have is an error', () => {
    const preview = comparePlan([], performances(row('a', 'J1', { categoryName: 'long-jump' })), { categories, removeMissing: true })
    expect(preview.errors).toEqual(['the category "long-jump" does not exist in the ruleset of the tournament'])
  })

  test('a performance moved onto the field of one that stays is an error', () => {
    const preview = comparePlan([stored('a'), stored('b', { locationName: 'F2' })], performances(row('a', 'J1', { locationName: 'F2' })), { categories, removeMissing: false })
    expect(preview.errors).toEqual(['slot 1, F2: "b" and "a" are planned on the same field'])
  })

  test('the errors of the rows are kept', () => {
    const { performances: p, errors } = plan(row('a', 'J1', { slotNumber: '' }))
    expect(comparePlan([], p, { categories, removeMissing: true, errors }).errors).toEqual(['row 2 (a): slotNumber "" is not a number'])
  })
})

describe('the stored plan as a file', () => {
  test('one row per judge, read back it is the same plan', () => {
    const { performances } = plan(row('a, "the first"', 'J1'), row('a, "the first"', 'J2'), row('b', '', { slotNumber: '2', judgeName: '', criteriaName: '', performerNumber: '' }))
    const csv = planToCsv('Example Cup', performances)
    expect(csv.split('\r\n')[0]).toBe('tournamentName,slotNumber,locationName,categoryName,performerName,performerNumber,clubName,performanceName,judgeDevice,judgeName,criteriaName')
    expect(csv.split('\r\n')[1]).toBe('Example Cup,1,F1,speed-u15,Team A,11,Example Club,"a, ""the first""",J1,Judge J1,speed')
    const back = groupPlanRows(readCsv<Partial<TournamentPlan>[]>(csv))
    expect(back.errors).toEqual([])
    expect(back.performances).toEqual(performances)
  })

  test('rows without slot and field are starts that are not planned yet: no performance and no error', () => {
    const row = { tournamentName: 'Cup', categoryName: 'speed', performerName: 'Stars', performerNumber: '401', clubName: 'Club A', performanceName: 'speed-Stars' }
    const grouped = groupPlanRows([
      { ...row, slotNumber: '', locationName: '' },
      { ...row, performerName: 'Comets', performanceName: 'speed-Comets', slotNumber: '2', locationName: 'F1', judgeDevice: 'J1', judgeName: 'One', criteriaName: 'speed' },
      // a field without a slot is a mistake, not an open start
      { ...row, performerName: 'Rockets', performanceName: 'speed-Rockets', slotNumber: '', locationName: 'F2' }
    ] as Partial<TournamentPlan>[])
    expect(grouped.unscheduled).toEqual(['speed-Stars'])
    expect(grouped.performances.map(p => p.performanceName)).toEqual(['speed-Comets', 'speed-Rockets'])
    expect(grouped.errors).toEqual(['row 4 (speed-Rockets): slotNumber "" is not a number'])
  })
})
