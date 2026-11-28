// Golden master test for the in-process calculation engine (src/calculation/engine.ts).
//
// The *.golden.json.gz files hold the answers of the legacy Node-RED engine, recorded over HTTP
// with record.mjs from the inputs of build-inputs.mjs:
//   postman.golden.json.gz    raw points of the committed postman test collections
//   synthetic.golden.json.gz  random + edge cases for every criteria of master-data/Criteria.csv
//   backup.golden.local.json.gz (optional, not committed) real competition raw points from ./backup
//
// legacy-node-red-flows.json is the last Node-RED flow; its function nodes must equal engine.ts.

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
      // Node-RED answered after a 30 s link-call timeout with message "timeout"; the inputs must match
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

  test('function bodies are the Node-RED function nodes (ignoring formatting and type annotations)', () => {
    const flows = JSON.parse(fs.readFileSync(path.join(__dirname, 'legacy-node-red-flows.json'), 'utf8'))
    const source = fs.readFileSync(path.join(__dirname, '../../src/calculation/engine.ts'), 'utf8')
    const normalize = (s: string) => s
      .replace(/\/\/ eslint-disable.*$/gm, '')
      .replace(/:\s*any\b/g, '')
      .replace(/;/g, '')
      .replace(/\s+/g, '')
      .replace(/\((\w+)\)=>/g, '$1=>') // `(judge) =>` vs `judge =>`
    const bodyOf = (fn: string) => {
      const start = source.indexOf(`export function ${fn} (msg: any) {`)
      const lines = source.slice(start).split('\n')
      return lines.slice(1, lines.indexOf('}')).join('\n')
    }
    for (const [node, fn] of [
      ['calculate(Sub)CriteriaPoints', 'calculateSubCriteriaPoints'],
      ['calculateAggregatedCriteriaPoints', 'calculateAggregatedCriteriaPoints'],
      ['calculateCategoryPoints', 'calculateCategoryPoints']
    ]) {
      const legacy = flows.find((n: { type: string, name: string }) => n.type === 'function' && n.name === node).func
      expect(normalize(bodyOf(fn))).toBe(normalize(legacy))
    }
  })
})
