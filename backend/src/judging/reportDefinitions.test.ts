import { builtInReportDefinitions, compareReportDefinitions, REPORT_DEFINITION_PARTS, validateReportDefinitions } from './reportDefinitions'

describe('report definitions of a ruleset', () => {
  test('the definitions built into the program are valid and complete', () => {
    const definitions = builtInReportDefinitions()
    expect(Object.keys(definitions).sort()).toEqual([...REPORT_DEFINITION_PARTS].sort())
    expect(validateReportDefinitions(definitions)).toEqual({ definitions, errors: [] })
    expect(validateReportDefinitions(JSON.parse(JSON.stringify(definitions))).errors).toEqual([])
  })

  test('what is wrong with a file is told', () => {
    expect(validateReportDefinitions([]).errors).toEqual(['the file is not a JSON object'])
    const { categoryOrder, ...incomplete } = builtInReportDefinitions()
    expect(Object.keys(categoryOrder).length).toBeGreaterThan(0)
    expect(validateReportDefinitions({ ...incomplete, extra: {} }).errors).toEqual(['categoryOrder is missing or not an object', 'extra is not a part of the report definitions'])
    const wrong = builtInReportDefinitions() as unknown as { [part: string]: { [key: string]: unknown } }
    wrong.categoryTitles.a = 1
    wrong.combinationPriority.b = { c: 'first' }
    wrong.combinationOrder.d = 2
    wrong.combinationMixed.e = { f: 'g' }
    expect(validateReportDefinitions(wrong).errors).toEqual([
      'categoryTitles.a is not a text',
      'combinationOrder.d is not an object',
      'combinationPriority.b.c is not a number',
      'combinationMixed.e.f is not a list of category names'
    ])
  })

  test('two definitions are compared entry by entry', () => {
    const stored = builtInReportDefinitions()
    expect(compareReportDefinitions(stored, builtInReportDefinitions())).toEqual([])
    const next = builtInReportDefinitions()
    const [title] = Object.keys(next.categoryTitles)
    const [combination] = Object.keys(next.combinationPriority)
    next.categoryTitles[title] = 'Another title'
    next.categoryTitles['new-category'] = 'New'
    delete next.combinationPriority[combination]
    expect(compareReportDefinitions(stored, next)).toEqual([
      { part: 'categoryTitles', added: ['new-category'], removed: [], changed: [title] },
      { part: 'combinationPriority', added: [], removed: [combination], changed: [] }
    ])
  })
})
