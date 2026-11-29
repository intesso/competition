// Golden master test for the in-process calculation engine (src/calculation/engine.ts).
//
// The *.golden.json.gz files hold the answers of the legacy Node-RED engine, recorded over HTTP
// with record.mjs from the inputs of build-inputs.mjs:
//   postman.golden.json.gz    raw points of the committed postman test collections
//   synthetic.golden.json.gz  random + edge cases for every criteria of master-data/Criteria.csv
//   backup.golden.local.json.gz (optional, not committed) real competition raw points from ./backup
//
// legacy-node-red-flows.json is the last Node-RED flow; the code of its function nodes is run against the engine.

import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { runCalculationEngine } from '../../src/calculation/engine'

interface GoldenCase {
  source: string
  input: unknown
  status: number
  output: Record<string, unknown>
}

function load (file: string): GoldenCase[] {
  const p = path.join(__dirname, file)
  if (!fs.existsSync(p)) return []
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8')).cases
}

function compare (cases: GoldenCase[]) {
  const mismatches: string[] = []
  for (const c of cases) {
    const { status, body } = runCalculationEngine(c.input)
    if (status !== c.status) {
      mismatches.push(`${c.source}: status ${status} != ${c.status}`)
      continue
    }
    if (status === 200) {
      const { meta, ...rest } = body
      if (meta?.target !== 'common' || typeof meta?.timestamp !== 'number') mismatches.push(`${c.source}: meta ${JSON.stringify(meta)}`)
      if (!isEqual(rest, c.output)) mismatches.push(`${c.source}: ${JSON.stringify(rest).slice(0, 300)} != ${JSON.stringify(c.output).slice(0, 300)}`)
    } else {
      // Node-RED answered after a 3 s link-call timeout with message "timeout"; the inputs must match
      if (!isEqual(body.inputs, c.output.inputs)) mismatches.push(`${c.source}: error inputs differ`)
    }
  }
  return mismatches
}

// exact deep equality of JSON values, key order ignored
function isEqual (a: unknown, b: unknown): boolean {
  return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b))
}
function sortKeys (v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v as object).sort().map(k => [k, sortKeys((v as Record<string, unknown>)[k])]))
  }
  return v
}

describe('calculation engine equals the legacy Node-RED engine', () => {
  test.each([
    ['postman.golden.json.gz', 400],
    ['synthetic.golden.json.gz', 2000],
    ['backup.golden.local.json.gz', 0]
  ])('%s', (file, minCases) => {
    const cases = load(file)
    expect(cases.length).toBeGreaterThanOrEqual(minCases)
    expect(compare(cases)).toEqual([])
  })

  test('golden master covers every branch of the bandwidth rule', () => {
    const hints = new Set<string>()
    for (const c of [...load('postman.golden.json.gz'), ...load('synthetic.golden.json.gz')]) {
      const criteria = (c.output.judgeCriteria || {}) as Record<string, { calculatedAggregatedCriteriaStats?: { hint: string } }>
      for (const cr of Object.values(criteria)) if (cr.calculatedAggregatedCriteriaStats) hints.add(cr.calculatedAggregatedCriteriaStats.hint)
    }
    expect([...hints].sort()).toEqual(['2Equal', 'allEqual', 'average', 'd1>5', 'd2>5', 'error', 'lessThan3Results', 'withinBandwidth'])
  })

  // The code of the three Node-RED function nodes, run as it is, against the engine. Without building blocks in
  // the input the engine must decide by the names exactly as that code did.
  describe('engine against the code of the Node-RED function nodes', () => {
    const flows = JSON.parse(fs.readFileSync(path.join(__dirname, 'legacy-node-red-flows.json'), 'utf8'))
    const node = (name: string) => flows.find((n: { type: string, name: string }) => n.type === 'function' && n.name === name).func
    // eslint-disable-next-line no-new-func
    const legacySteps = ['calculate(Sub)CriteriaPoints', 'calculateAggregatedCriteriaPoints', 'calculateCategoryPoints'].map(name => new Function('msg', node(name)))
    function legacy (input: unknown) {
      const msg = { payload: JSON.parse(JSON.stringify(input)) }
      try {
        legacySteps.forEach(step => step(msg))
      } catch (error) {
        return { failed: true }
      }
      return JSON.parse(JSON.stringify(msg.payload))
    }
    function engine (input: unknown) {
      const { status, body } = runCalculationEngine(input)
      if (status !== 200) return { failed: true }
      // meta only holds a timestamp
      const rest = { ...body }
      delete rest.meta
      return rest
    }

    // seeded, so a failure can be repeated
    let seed = 20261129
    const random = () => {
      seed = (seed + 0x6D2B79F5) >>> 0
      let t = seed
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const int = (from: number, to: number) => from + Math.floor(random() * (to - from + 1))
    const pick = <T>(values: T[]) => values[Math.floor(random() * values.length)]

    const CRITERIA_NAMES = ['speed', 'tripleUnders', 'difficulty', 'presentation', 'deductions', 'doubleUnders']
    const SUB_NAMES = ['count', 'falseStart', 'countFirstTry', 'countSecondTry', 'level2', 'onRhythm', 'countTry', 'counter']
    const WEIGHTS = [100, -500, 160, 333.3333333, 16.66666667, -25, 0]

    function randomInput (rules: (criteriaName: string, subCriteriaName?: string) => object = () => ({})) {
      const judgeCriteria: Record<string, unknown> = {}
      for (const criteriaName of CRITERIA_NAMES.filter(() => random() < 0.5)) {
        const subs = SUB_NAMES.filter(() => random() < 0.4)
        const weights = subs.map(() => pick(WEIGHTS))
        const base = int(0, 300)
        judgeCriteria[criteriaName] = {
          criteriaName,
          criteriaWeight: pick([100, 50, 35, 15]),
          ...rules(criteriaName),
          judges: Array.from({ length: int(0, 5) }, (_, j) => ({
            judgeId: `J${j + 1}`,
            subCriteriaPoints: Object.fromEntries(subs.map((subCriteriaName, k) => [subCriteriaName, {
              subCriteriaName,
              subCriteriaWeight: random() < 0.5 ? weights[k] : String(weights[k]),
              ...rules(criteriaName, subCriteriaName),
              // judges close to each other, exactly at the tolerance, far apart
              value: Math.max(0, base + pick([0, 0, 1, -1, 2, 5, -5, 6, -6, 12, int(-30, 30)]))
            }]))
          }))
        }
      }
      return { judgeCriteria }
    }

    test('same result for 20,000 random inputs without building blocks', () => {
      for (let i = 0; i < 20000; i++) {
        const input = randomInput()
        expect(engine(input)).toEqual(legacy(input))
      }
    })

    test('the building blocks written out as in master-data/Criteria.csv give the same result as the names', () => {
      // what the legacy code decided by name, as explicit values
      const explicit = (criteriaName: string, subCriteriaName?: string) => {
        const counted = criteriaName === 'speed' || criteriaName === 'tripleUnders'
        if (subCriteriaName !== undefined) {
          return { subCriteriaAggregation: subCriteriaName.startsWith('count') && subCriteriaName.endsWith('Try') ? 'max' : 'sum' }
        }
        return { criteriaAggregation: counted ? 'bandwidth' : 'average', criteriaRounding: counted ? 'ceil' : 'decimal1', ...(counted ? { criteriaTolerance: 5 } : {}) }
      }
      // remove the building blocks again: they are part of the engine's answer, the legacy code did not know them
      const strip = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (key, v) =>
        ['criteriaAggregation', 'criteriaRounding', 'criteriaTolerance', 'subCriteriaAggregation'].includes(key) ? undefined : v))
      for (let i = 0; i < 20000; i++) {
        const state = seed
        const plain = randomInput()
        seed = state
        const withRules = randomInput(explicit)
        expect(strip(engine(withRules))).toEqual(legacy(plain))
      }
    })
  })

  describe('building blocks from the definition', () => {
    const judges = (...points: number[]) => points.map((value, i) => ({ judgeId: `J${i + 1}`, subCriteriaPoints: { jumps: { subCriteriaName: 'jumps', subCriteriaWeight: 100, value } } }))
    const calculate = (criteria: object) => runCalculationEngine({ judgeCriteria: { c: { criteriaName: 'doubleUnders', criteriaWeight: 100, ...criteria } } }).body

    test('a counted criteria with its own name is combined with the bandwidth rule when the definition says so', () => {
      // by its name it would be averaged: (60 + 61 + 80) / 3 = 67
      expect(calculate({ judges: judges(60, 61, 80) }).calculatedCategoryPoints).toBe(67)
      const counted = calculate({ criteriaAggregation: 'bandwidth', criteriaRounding: 'ceil', judges: judges(60, 61, 80) })
      expect(counted.judgeCriteria.c.calculatedAggregatedCriteriaStats.hint).toBe('d2>5')
      expect(counted.calculatedCategoryPoints).toBe(61) // ceil((60 + 61) / 2)
    })

    test('the tolerance of the bandwidth rule comes from the definition', () => {
      const rules = { criteriaAggregation: 'bandwidth', criteriaRounding: 'ceil' }
      // 3 apart: inside the default tolerance of 5, outside a tolerance of 2
      expect(calculate({ ...rules, judges: judges(60, 61, 64) }).judgeCriteria.c.calculatedAggregatedCriteriaStats.hint).toBe('withinBandwidth')
      const strict = calculate({ ...rules, criteriaTolerance: 2, judges: judges(60, 61, 64) })
      expect(strict.judgeCriteria.c.calculatedAggregatedCriteriaStats.hint).toBe('d2>5')
      expect(strict.calculatedCategoryPoints).toBe(61)
    })

    test('rounding comes from the definition, also when the judges are too far apart', () => {
      expect(calculate({ criteriaRounding: 'ceil', judges: judges(60, 61, 61) }).calculatedCategoryPoints).toBe(61) // average 60.67 rounded up
      expect(calculate({ criteriaAggregation: 'bandwidth', criteriaRounding: 'decimal1', judges: judges(60, 61, 63) }).calculatedCategoryPoints).toBe(61.3)
      // no result: 0 with the error noted, no crash
      const apart = calculate({ criteriaAggregation: 'bandwidth', criteriaRounding: 'decimal1', judges: judges(40, 60, 80) })
      expect(apart.calculatedCategoryPoints).toBe(0)
      expect(apart.judgeCriteria.c.calculatedAggregatedCriteriaStats.hint).toBe('error')
    })

    test('best try or sum per sub criteria comes from the definition', () => {
      const tries = (rule?: string) => runCalculationEngine({
        judgeCriteria: {
          c: {
            criteriaName: 'attempts',
            criteriaWeight: 100,
            judges: [{ judgeId: 'J1', subCriteriaPoints: { first: { subCriteriaName: 'first', subCriteriaWeight: 100, value: 30, ...(rule ? { subCriteriaAggregation: rule } : {}) }, second: { subCriteriaName: 'second', subCriteriaWeight: 100, value: 42, ...(rule ? { subCriteriaAggregation: rule } : {}) } } }]
          }
        }
      }).body.calculatedCategoryPoints
      expect(tries()).toBe(72) // by the names: added up
      expect(tries('max')).toBe(42)
      expect(tries('sum')).toBe(72)
    })

    test('values that are not building blocks are ignored (decided by the name as before)', () => {
      const result = calculate({ criteriaName: 'speed', criteriaAggregation: 'median', criteriaRounding: 'floor', criteriaTolerance: 'x', judges: judges(60, 61, 80) })
      expect(result.judgeCriteria.c.calculatedAggregationMethod).toBe('bandwidth')
      expect(result.calculatedCategoryPoints).toBe(61)
    })
  })
})
