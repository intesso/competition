import { parseTestCases, runRulesetTestCases, RulesetTestCase, TestDefinitions, testTemplateCsv } from './rulesetTests'

const sub = (subCriteriaName: string, subCriteriaWeight: number) => ({ subCriteriaName, subCriteriaWeight, valueType: 'integer', rangeStart: 0, rangeEnd: 500, step: 1 })
const definitions: TestDefinitions = {
  categories: [{ categoryName: 'speed-u15', judgingRuleId: 'rule-speed' }, { categoryName: 'freestyle-u15', judgingRuleId: 'rule-freestyle' }],
  criteria: [
    { judgingRuleId: 'rule-speed', criteriaName: 'speed', criteriaWeight: 100, subCriteriaDefinition: { count: sub('count', 100), falseStart: sub('falseStart', -500) } },
    { judgingRuleId: 'rule-freestyle', criteriaName: 'difficulty', criteriaWeight: 50, subCriteriaDefinition: { level: sub('level', 100) } },
    { judgingRuleId: 'rule-freestyle', criteriaName: 'presentation', criteriaWeight: 50, subCriteriaDefinition: { rhythm: sub('rhythm', 100) } }
  ]
}
const speed = (name: string, counts: number[], expected: RulesetTestCase['expected'], falseStarts: number[] = []): RulesetTestCase => ({
  name,
  categoryName: 'speed-u15',
  judges: counts.map((count, i) => ({ judgeId: `J${i + 1}`, criteriaName: 'speed', values: { count, falseStart: falseStarts[i] ?? 0 } })),
  expected
})

describe('tests of a ruleset per category', () => {
  test('a test passes when the engine calculates what it expects', () => {
    const [equal, falseStart] = runRulesetTestCases(definitions, [
      speed('three judges count the same', [100, 100, 100], { categoryPoint: 100, criteria: { speed: 100 } }),
      speed('a false start costs five jumps', [100, 100, 100], { categoryPoint: 95 }, [1, 1, 1])
    ])
    expect(equal).toEqual({ name: 'three judges count the same', categoryName: 'speed-u15', outcome: 'passed', problems: [], actual: { categoryPoint: 100, criteria: { speed: 100 } } })
    expect(falseStart.outcome).toBe('passed')
  })

  test('a test fails with what was expected and what was calculated', () => {
    const [result] = runRulesetTestCases(definitions, [speed('wrong expectation', [100, 100, 100], { categoryPoint: 99, criteria: { speed: 100, difficulty: 3 } })])
    expect(result.outcome).toBe('failed')
    expect(result.problems).toEqual(['category point: expected 99, calculated 100', 'criteria difficulty: expected 3, but no judge of the test judges it'])
  })

  test('a test without expectations shows what comes out', () => {
    const [result] = runRulesetTestCases(definitions, [{
      name: 'freestyle',
      categoryName: 'freestyle-u15',
      judges: [
        { judgeId: 'J1', criteriaName: 'difficulty', values: { level: 6 } },
        { judgeId: 'J2', criteriaName: 'difficulty', values: { level: 8 } },
        { judgeId: 'J3', criteriaName: 'presentation', values: { rhythm: 9 } }
      ],
      expected: {}
    }])
    expect(result.outcome).toBe('unchecked')
    expect(result.actual.criteria).toEqual({ difficulty: 7, presentation: 9 })
    expect(result.actual.categoryPoint).toBe(8)
  })

  test('what the ruleset does not have is a problem of the test, not a crash', () => {
    const results = runRulesetTestCases(definitions, [
      { ...speed('unknown category', [1], {}), categoryName: 'long-jump' },
      { name: 'unknown criteria', categoryName: 'speed-u15', judges: [{ judgeId: 'J1', criteriaName: 'style', values: { a: 1 } }], expected: {} },
      { name: 'unknown sub criteria', categoryName: 'speed-u15', judges: [{ judgeId: 'J1', criteriaName: 'speed', values: { jumps: 1 } }], expected: {} }
    ])
    expect(results.map(r => [r.outcome, r.problems])).toEqual([
      ['failed', ['the category "long-jump" does not exist in the ruleset']],
      ['failed', ['the category has no criteria "style"']],
      ['failed', ['the criteria "speed" has no sub criteria "jumps"']]
    ])
  })
})

describe('test cases as a file', () => {
  const csv = [
    'test,categoryName,judgeId,criteriaName,subCriteriaName,value,expectedCategoryPoint,expectedCriteriaPoint',
    'equal,speed-u15,J1,speed,count,100,100,100',
    'equal,speed-u15,J1,speed,falseStart,0,,',
    'equal,speed-u15,J2,speed,count,100,,',
    'equal,speed-u15,J3,speed,count,100,,'
  ].join('\r\n')

  test('csv rows become test cases, read from JSON they are the same', () => {
    const { cases, errors } = parseTestCases(csv)
    expect(errors).toEqual([])
    expect(cases).toEqual([{
      name: 'equal',
      categoryName: 'speed-u15',
      judges: [{ judgeId: 'J1', criteriaName: 'speed', values: { count: 100, falseStart: 0 } }, { judgeId: 'J2', criteriaName: 'speed', values: { count: 100 } }, { judgeId: 'J3', criteriaName: 'speed', values: { count: 100 } }],
      expected: { categoryPoint: 100, criteria: { speed: 100 } }
    }])
    expect(parseTestCases(JSON.stringify(cases))).toEqual({ cases, errors: [] })
    expect(runRulesetTestCases(definitions, cases)[0].outcome).toBe('passed')
  })

  test('what is wrong with a file is told with its row', () => {
    expect(parseTestCases('').errors).toEqual(['the file is empty'])
    expect(parseTestCases('[{"name":"a"}]').errors).toEqual(['test 1 (a): name or categoryName is missing'])
    expect(parseTestCases('test,categoryName,judgeId,criteriaName,subCriteriaName,value\nx,speed-u15,J1,speed,count,many\n').errors).toEqual(['row 2 (x): value "many" is not a number', 'x: no values of a judge'])
    expect(parseTestCases('{ not json').errors[0]).toContain('the file is not JSON')
  })

  test('the template has one test per category with every sub criteria, and runs', () => {
    const template = testTemplateCsv(definitions)
    const { cases, errors } = parseTestCases(template)
    expect(errors).toEqual([])
    expect(cases.map(c => c.name)).toEqual(['freestyle-u15 1', 'speed-u15 1'])
    expect(runRulesetTestCases(definitions, cases).map(r => r.outcome)).toEqual(['unchecked', 'unchecked'])
  })
})
