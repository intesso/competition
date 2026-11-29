import { parseDefinitionTexts, recogniseDefinitionFile } from './definitions'

describe('csv files of the definitions', () => {
  test('a file is recognised by its columns', () => {
    expect(recogniseDefinitionFile(['id', 'judgingRuleName', 'judgingRuleDescription'])).toBe('JudgingRule.csv')
    expect(recogniseDefinitionFile(['id', 'judgingRuleId', 'judgingRuleName', 'competition', 'categoryName'])).toBe('Category.csv')
    expect(recogniseDefinitionFile(['Id', 'judgingRuleId', 'judgingRuleName', 'criteriaName', 'subCriteriaName'])).toBe('Criteria.csv')
    expect(recogniseDefinitionFile(['combinationId', 'combinationName', 'categoryId', 'categoryName', 'categoryWeight'])).toBe('Combination.csv')
    expect(recogniseDefinitionFile(['tournamentName', 'slotNumber', 'performanceName'])).toBeNull()
  })

  test('texts become the rows of their file, in any order, also with a byte order mark', () => {
    const { files, errors } = parseDefinitionTexts([
      'combinationId,combinationName,categoryId,categoryName,categoryWeight\r\nc1,Overall,k1,speed-u15,100\r\n',
      '\uFEFFid,judgingRuleName,judgingRuleDescription\r\nj1,speed,\r\n'
    ])
    expect(errors).toEqual([])
    expect(Object.keys(files).sort()).toEqual(['Combination.csv', 'JudgingRule.csv'])
    expect(files['JudgingRule.csv']).toEqual([{ id: 'j1', judgingRuleName: 'speed', judgingRuleDescription: '' }])
  })

  test('what is not a definitions file is told', () => {
    expect(parseDefinitionTexts(['a,b\n1,2\n']).errors).toEqual(['file 1 is none of JudgingRule.csv, Category.csv, Criteria.csv, Combination.csv (columns: a, b …)'])
    expect(parseDefinitionTexts(['id,judgingRuleName\n']).errors).toEqual(['file 1 holds no rows'])
    const rule = 'id,judgingRuleName,judgingRuleDescription\nj1,speed,\n'
    expect(parseDefinitionTexts([rule, rule]).errors).toEqual(['JudgingRule.csv was given twice'])
  })
})
