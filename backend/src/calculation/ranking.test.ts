import { CalculationService } from './service'
import { bestResult, isBetterResult, rankingDirection } from './rules'

// no database: only the ranking of category points that are already there
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const service = new CalculationService((() => ({})) as any)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const points = (...values: (number | [number, boolean])[]): any[] => values.map((v, i) => ({
  id: `p${i + 1}`,
  categoryPoint: Array.isArray(v) ? v[0] : v,
  disqualified: Array.isArray(v) ? v[1] : false
}))
const ranks = (values: (number | [number, boolean])[], direction?: 'asc' | 'desc') =>
  Object.fromEntries(service.calculateCategoryRanksFromCategoryPoints(points(...values), direction).map(r => [r.id, r.categoryRank]))

describe('ranking of a category', () => {
  test('the higher result wins when the category says nothing (as always)', () => {
    expect(ranks([70, 90, 80])).toEqual({ p1: 3, p2: 1, p3: 2 })
    expect(ranks([70, 90, 80], 'desc')).toEqual({ p1: 3, p2: 1, p3: 2 })
  })

  test('the lower result wins where the category says so (times)', () => {
    expect(ranks([12.4, 11.9, 12.1], 'asc')).toEqual({ p1: 3, p2: 1, p3: 2 })
  })

  test('equal results share a rank and the next rank is left out, in both directions', () => {
    expect(ranks([80, 90, 80, 70])).toEqual({ p2: 1, p1: 2, p3: 2, p4: 4 })
    expect(ranks([12.1, 11.9, 12.1, 12.5], 'asc')).toEqual({ p2: 1, p1: 2, p3: 2, p4: 4 })
  })

  test('a disqualified performance gets no rank and takes none', () => {
    expect(ranks([[95, true], 90, 80])).toEqual({ p1: -1, p2: 1, p3: 2 })
    expect(ranks([[10.5, true], 11.9, 12.1], 'asc')).toEqual({ p1: -1, p2: 1, p3: 2 })
  })
})

describe('direction of a ranking', () => {
  test('comes from the definition of the category, empty means the higher result wins', () => {
    expect(rankingDirection({ rankingDirection: 'asc' })).toBe('asc')
    expect(rankingDirection({ rankingDirection: 'desc' })).toBe('desc')
    expect(rankingDirection({ rankingDirection: null })).toBe('desc')
    expect(rankingDirection({})).toBe('desc')
    expect(rankingDirection(null)).toBe('desc')
  })

  test('tells the better of two results and the best of many', () => {
    expect(isBetterResult(300, 289, 'desc')).toBe(true)
    expect(isBetterResult(289, 289, 'desc')).toBe(false)
    expect(isBetterResult(11.9, 12.1, 'asc')).toBe(true)
    expect(isBetterResult(12.1, 12.1, 'asc')).toBe(false)
    const records = [{ id: 'a', value: 289 }, { id: 'b', value: 327 }, { id: 'c', value: 301 }]
    expect(bestResult(records, r => r.value, 'desc')?.id).toBe('b')
    expect(bestResult(records, r => r.value, 'asc')?.id).toBe('a')
    expect(bestResult([], () => 0, 'desc')).toBeUndefined()
  })
})
