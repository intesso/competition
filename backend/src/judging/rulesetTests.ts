// Tests of a ruleset per category and discipline, as data: what the judges enter and what has to come out.
// They are the acceptance of a ruleset before a competition and run through the calculation engine itself,
// without touching the results of any tournament.
//
// As JSON:
//   [{ "name": "U15 speed, three judges close together", "categoryName": "single-u15-advanced-speed-30sSingleRope",
//      "judges": [{ "judgeId": "J1", "criteriaName": "speed", "values": { "count": 100, "falseStart": 0 } }, …],
//      "expected": { "categoryPoint": 101, "criteria": { "speed": 101 } } }]
//
// As csv (Excel), one row per value; the expected numbers stand on any row of the test / of the criteria:
//   test,categoryName,judgeId,criteriaName,subCriteriaName,value,expectedCategoryPoint,expectedCriteriaPoint
import { runCalculationEngine } from '../calculation/engine'
import { criteriaRuleFields, withSubCriteriaRules } from '../calculation/rules'
import { readCsv } from '../lib/db/csv-import'
import { toCsv } from '../lib/csv'

export interface RulesetTestCase {
  name: string
  categoryName: string
  judges: { judgeId: string, criteriaName: string, values: { [subCriteriaName: string]: number } }[]
  expected: { categoryPoint?: number, criteria?: { [criteriaName: string]: number | null } }
}

// the definitions a test runs against: the categories and criteria of one ruleset
export interface TestDefinitions {
  categories: { categoryName: string, judgingRuleId: string }[]
  criteria: { judgingRuleId: string, criteriaName: string, criteriaWeight: number, subCriteriaDefinition: unknown }[]
}

export interface RulesetTestResult {
  name: string
  categoryName: string
  // 'passed', 'failed', or 'unchecked' when the test expects nothing (it only shows what comes out)
  outcome: 'passed' | 'failed' | 'unchecked'
  problems: string[]
  actual: { categoryPoint: number | null, criteria: { [criteriaName: string]: number | null } }
}

export const TEST_CSV_COLUMNS = ['test', 'categoryName', 'judgeId', 'criteriaName', 'subCriteriaName', 'value', 'expectedCategoryPoint', 'expectedCriteriaPoint']

const same = (a: number | null | undefined, b: number | null | undefined) => (a === null || a === undefined || b === null || b === undefined ? a === b : Math.abs(a - b) < 1e-9)

function parseNumber (value: unknown): number | null | undefined {
  const s = value === null || value === undefined ? '' : String(value).trim()
  if (s === '') return undefined
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

// Test cases out of the text of a JSON or csv file, and what is wrong with it.
export function parseTestCases (text: string): { cases: RulesetTestCase[], errors: string[] } {
  const errors: string[] = []
  const trimmed = String(text ?? '').replace(/^\uFEFF/, '').trim()
  if (!trimmed) return { cases: [], errors: ['the file is empty'] }
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (error) {
      return { cases: [], errors: [`the file is not JSON: ${error instanceof Error ? error.message : error}`] }
    }
    const list = Array.isArray(parsed) ? parsed : [parsed]
    const cases: RulesetTestCase[] = []
    list.forEach((raw, i) => {
      const c = (raw ?? {}) as Partial<RulesetTestCase>
      const where = `test ${i + 1}${c.name ? ` (${c.name})` : ''}`
      if (!c.name || !c.categoryName) errors.push(`${where}: name or categoryName is missing`)
      else if (!Array.isArray(c.judges) || !c.judges.length) errors.push(`${where}: judges are missing`)
      else if (c.judges.some(j => !j || !j.judgeId || !j.criteriaName || !j.values || typeof j.values !== 'object')) errors.push(`${where}: a judge needs judgeId, criteriaName and values`)
      else cases.push({ name: String(c.name), categoryName: String(c.categoryName), judges: c.judges, expected: c.expected ?? {} })
    })
    return { cases, errors }
  }

  let rows: { [column: string]: string }[]
  try {
    rows = readCsv<{ [column: string]: string }[]>(trimmed)
  } catch (error) {
    return { cases: [], errors: [`the file is neither JSON nor csv: ${error instanceof Error ? error.message : error}`] }
  }
  const byName = new Map<string, RulesetTestCase>()
  rows.forEach((row, i) => {
    const line = `row ${i + 2}`
    const name = (row.test ?? '').trim()
    if (!name) {
      errors.push(`${line}: test is missing`)
      return
    }
    let test = byName.get(name)
    if (!test) {
      test = { name, categoryName: (row.categoryName ?? '').trim(), judges: [], expected: {} }
      if (!test.categoryName) errors.push(`${line} (${name}): categoryName is missing`)
      byName.set(name, test)
    } else if ((row.categoryName ?? '').trim() && (row.categoryName ?? '').trim() !== test.categoryName) {
      errors.push(`${line} (${name}): categoryName differs from an earlier row of this test`)
    }
    const judgeId = (row.judgeId ?? '').trim()
    const criteriaName = (row.criteriaName ?? '').trim()
    const subCriteriaName = (row.subCriteriaName ?? '').trim()
    const value = parseNumber(row.value)
    if (judgeId || subCriteriaName) {
      if (!judgeId || !criteriaName || !subCriteriaName) errors.push(`${line} (${name}): judgeId, criteriaName and subCriteriaName belong together`)
      else if (value === null || value === undefined) errors.push(`${line} (${name}): value "${row.value ?? ''}" is not a number`)
      else {
        let judge = test.judges.find(j => j.judgeId === judgeId && j.criteriaName === criteriaName)
        if (!judge) {
          judge = { judgeId, criteriaName, values: {} }
          test.judges.push(judge)
        }
        judge.values[subCriteriaName] = value
      }
    }
    const expectedCategoryPoint = parseNumber(row.expectedCategoryPoint)
    if (expectedCategoryPoint === null) errors.push(`${line} (${name}): expectedCategoryPoint "${row.expectedCategoryPoint}" is not a number`)
    else if (expectedCategoryPoint !== undefined) test.expected.categoryPoint = expectedCategoryPoint
    const expectedCriteriaPoint = parseNumber(row.expectedCriteriaPoint)
    if (expectedCriteriaPoint === null) errors.push(`${line} (${name}): expectedCriteriaPoint "${row.expectedCriteriaPoint}" is not a number`)
    else if (expectedCriteriaPoint !== undefined && criteriaName) test.expected.criteria = { ...(test.expected.criteria ?? {}), [criteriaName]: expectedCriteriaPoint }
  })
  for (const test of byName.values()) {
    if (!test.judges.length) errors.push(`${test.name}: no values of a judge`)
  }
  return { cases: [...byName.values()], errors }
}

// Runs the test cases through the calculation engine, with the definitions as they are given.
export function runRulesetTestCases (definitions: TestDefinitions, cases: RulesetTestCase[]): RulesetTestResult[] {
  return cases.map((test) => {
    const result: RulesetTestResult = { name: test.name, categoryName: test.categoryName, outcome: 'failed', problems: [], actual: { categoryPoint: null, criteria: {} } }
    const category = definitions.categories.find(c => c.categoryName === test.categoryName)
    if (!category) {
      result.problems.push(`the category "${test.categoryName}" does not exist in the ruleset`)
      return result
    }
    const criteriaOfRule = definitions.criteria.filter(c => c.judgingRuleId === category.judgingRuleId)
    // the message the backend sends to the engine for a performance (JudgingRuleService.prepareCalculationMessage)
    const judgeCriteria: { [criteriaName: string]: { [key: string]: unknown, judges: unknown[] } } = {}
    for (const judge of test.judges) {
      const criteria = criteriaOfRule.find(c => c.criteriaName === judge.criteriaName)
      if (!criteria) {
        result.problems.push(`the category has no criteria "${judge.criteriaName}"`)
        continue
      }
      const definition = (criteria.subCriteriaDefinition ?? {}) as { [subCriteriaName: string]: { [key: string]: unknown } }
      for (const subCriteriaName of Object.keys(judge.values)) {
        if (!(subCriteriaName in definition)) result.problems.push(`the criteria "${judge.criteriaName}" has no sub criteria "${subCriteriaName}"`)
      }
      // a sub criteria the test does not name is 0, as on a judge device nobody touched
      const subCriteriaPoints = Object.fromEntries(Object.entries(definition).map(([name, sub]) => [name, { ...sub, value: judge.values[name] ?? 0 }]))
      judgeCriteria[criteria.criteriaName] = judgeCriteria[criteria.criteriaName] ?? {
        criteriaName: criteria.criteriaName,
        criteriaWeight: criteria.criteriaWeight,
        ...criteriaRuleFields(criteria),
        judges: []
      }
      judgeCriteria[criteria.criteriaName].judges.push({ judgeId: judge.judgeId, judgeName: judge.judgeId, subCriteriaPoints: withSubCriteriaRules(subCriteriaPoints, criteria.subCriteriaDefinition) })
    }
    if (result.problems.length) return result

    const { status, body } = runCalculationEngine({ categoryName: test.categoryName, disqualified: false, judgeCriteria, calculatedCategoryPoints: 0 })
    if (status !== 200) {
      result.problems.push('the engine could not calculate this')
      return result
    }
    const calculated = body as { calculatedCategoryPoints?: number, judgeCriteria?: { [criteriaName: string]: { calculatedAggregatedCriteriaPoints?: number | null } } }
    result.actual.categoryPoint = calculated.calculatedCategoryPoints ?? null
    for (const [criteriaName, criteria] of Object.entries(calculated.judgeCriteria ?? {})) result.actual.criteria[criteriaName] = criteria.calculatedAggregatedCriteriaPoints ?? null

    let expectations = 0
    if (test.expected.categoryPoint !== undefined) {
      expectations++
      if (!same(test.expected.categoryPoint, result.actual.categoryPoint)) result.problems.push(`category point: expected ${test.expected.categoryPoint}, calculated ${result.actual.categoryPoint}`)
    }
    for (const [criteriaName, expected] of Object.entries(test.expected.criteria ?? {})) {
      expectations++
      if (!(criteriaName in result.actual.criteria)) result.problems.push(`criteria ${criteriaName}: expected ${expected}, but no judge of the test judges it`)
      else if (!same(expected, result.actual.criteria[criteriaName])) result.problems.push(`criteria ${criteriaName}: expected ${expected}, calculated ${result.actual.criteria[criteriaName]}`)
    }
    result.outcome = result.problems.length ? 'failed' : expectations ? 'passed' : 'unchecked'
    return result
  })
}

// A csv file to start from: one test per category with one judge per criteria and every sub criteria at 0.
// The expected numbers are empty: run it, check the calculated numbers by hand and write them in.
export function testTemplateCsv (definitions: TestDefinitions): string {
  const rows: unknown[][] = []
  for (const category of [...definitions.categories].sort((a, b) => a.categoryName.localeCompare(b.categoryName))) {
    for (const criteria of definitions.criteria.filter(c => c.judgingRuleId === category.judgingRuleId)) {
      for (const subCriteriaName of Object.keys((criteria.subCriteriaDefinition ?? {}) as object)) {
        rows.push([`${category.categoryName} 1`, category.categoryName, 'J1', criteria.criteriaName, subCriteriaName, 0, '', ''])
      }
    }
  }
  return toCsv(TEST_CSV_COLUMNS, rows)
}

// the test cases of a file, run and counted
export function summariseTestRun (definitions: TestDefinitions, text: string) {
  const { cases, errors } = parseTestCases(text)
  const results = runRulesetTestCases(definitions, cases)
  const count = (outcome: RulesetTestResult['outcome']) => results.filter(r => r.outcome === outcome).length
  return { errors, results, passed: count('passed'), failed: count('failed'), unchecked: count('unchecked') }
}
