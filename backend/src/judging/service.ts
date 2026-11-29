import { groupBy, keyBy } from 'lodash'
import { IGetApplicationContext } from '../../applicationContext'
import { CalculationPointsInput, CalculationJudgeCriteriaGroup } from '../calculation/interfaces'
import { criteriaRuleFields, withSubCriteriaRules } from '../calculation/rules'
import { Id, isNotNull, newRecordAttributes } from '../lib/common'
import { Category as CategoryDAO } from '../lib/db/__generated__'
import { DefinitionsPreview, exportDefinitionFile, previewOrApplyDefinitions } from './definitions'
import { summariseTestRun, TestDefinitions, testTemplateCsv } from './rulesetTests'
import { builtInReportDefinitions, compareReportDefinitions, findStoredReportDefinitions, ReportDefinitions, storeReportDefinitions, validateReportDefinitions } from './reportDefinitions'
import { DEFINITION_FILES, DefinitionFile } from '../lib/db-tools/update-db'
import { IJudgingRuleContext, Criteria, RawPoint, JudgingRule, Category, Combination, ReportDefinitionsPreview, RulesetInfo, RulesetInput, RulesetTestRun, WeightedCategory } from './interfaces'
import { listCategories, getCategoryByCategoryName, getCategoryById, findCriteriaByCategoryId, findJudgingRuleByCategoryId, findJudgingRuleById, findRawPoints, getCriteriaById, insertCategory, insertCategoryCombination, insertCombination, insertCriteria, insertJudgingRule, insertOrUpdateRawPoint, listCriteria, listCombinations, listCategoryCombinations, getCriteriaByCategoryIdAndName, deleteRawPointsForPerformance, deleteRawPoint, getRawPointById, backupRawPoint, getRawPoint, getCurrentRuleset, listRulesets, setCurrentRuleset, updateRuleset } from './repository'

let _categoriesLookup: {[key: string]: (Category & Id)} | null = null
let _criteriaLookup: {[key: string]: (Criteria & Id)} | null = null
// rulesetId ('' for none) -> report definitions
const _reportDefinitions = new Map<string, ReportDefinitions>()

export class JudgingRuleService implements IJudgingRuleContext {
  getApplicationContext
  constructor (getApplicationContext : IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  async addCategory (c: Omit<Category, 'id'>): Promise<Category | null> {
    return await insertCategory(c)
  }

  async listCategories (rulesetId?: string | null): Promise<(Category & Id)[] | null> {
    if (!_categoriesLookup) {
      const c = await listCategories()
      if (c) {
        _categoriesLookup = c.reduce((memo, it) => {
          memo[it.id] = it
          return memo
        }, {} as {[key: string]: Category})
      }
    }
    const all = Object.values(_categoriesLookup || {})
    return rulesetId ? all.filter(c => (c as { rulesetId?: string | null }).rulesetId === rulesetId) : all
  }

  async listRulesets (): Promise<RulesetInfo[]> {
    const current = await getCurrentRuleset()
    return (await listRulesets()).map(r => ({ id: r.id, organiserId: r.organiserId, rulesetName: r.rulesetName, rulesetVersion: r.rulesetVersion, current: r.id === current?.id }))
  }

  async getCurrentRuleset (): Promise<RulesetInfo | null> {
    return (await this.listRulesets()).find(r => r.current) ?? null
  }

  async updateRuleset (id: string, input: RulesetInput): Promise<RulesetInfo | null> {
    const rulesets = await listRulesets()
    const ruleset = rulesets.find(r => r.id === id)
    if (!ruleset) return null
    const change: RulesetInput = {}
    if (input.rulesetName !== undefined) change.rulesetName = String(input.rulesetName).trim()
    if (input.rulesetVersion !== undefined) change.rulesetVersion = String(input.rulesetVersion).trim()
    if (change.rulesetName === '' || change.rulesetVersion === '') throw new Error('name and version of a ruleset must not be empty')
    const name = change.rulesetName ?? ruleset.rulesetName
    const version = change.rulesetVersion ?? ruleset.rulesetVersion
    if (rulesets.some(r => r.id !== id && r.rulesetName === name && r.rulesetVersion === version)) throw new Error(`the ruleset "${name}" version "${version}" exists already`)
    if (input.organiserId !== undefined) {
      if (input.organiserId !== null && !(await this.getApplicationContext().people.getOrganisationById(input.organiserId))) throw new Error('unknown organisation')
      change.organiserId = input.organiserId
    }
    const { current, ...values } = { ...change, current: input.current }
    await updateRuleset(id, values)
    if (current === true) await setCurrentRuleset(id)
    return (await this.listRulesets()).find(r => r.id === id) ?? null
  }

  resetDefinitions () {
    _categoriesLookup = null
    _criteriaLookup = null
    _reportDefinitions.clear()
  }

  // ---------- tests of a ruleset per category (see rulesetTests.ts) ----------

  private async getTestDefinitions (rulesetId: string): Promise<TestDefinitions | null> {
    if (!(await listRulesets()).some(r => r.id === rulesetId)) return null
    const categories = (await listCategories()).filter(c => c.rulesetId === rulesetId)
    const judgingRuleIds = new Set(categories.map(c => c.judgingRuleId))
    const criteria = (await listCriteria()).filter(c => judgingRuleIds.has(c.judgingRuleId))
    return { categories, criteria }
  }

  async runRulesetTests (rulesetId: string, text: string): Promise<RulesetTestRun | null> {
    const definitions = await this.getTestDefinitions(rulesetId)
    if (!definitions) return null
    return summariseTestRun(definitions, text)
  }

  async getRulesetTestTemplate (rulesetId: string): Promise<string | null> {
    const definitions = await this.getTestDefinitions(rulesetId)
    return definitions ? testTemplateCsv(definitions) : null
  }

  // ---------- report definitions (see reportDefinitions.ts) ----------

  async getReportDefinitions (rulesetId: string | null): Promise<ReportDefinitions> {
    const key = rulesetId ?? ''
    let definitions = _reportDefinitions.get(key)
    if (!definitions) {
      definitions = (rulesetId ? await findStoredReportDefinitions(rulesetId) : null) ?? builtInReportDefinitions()
      _reportDefinitions.set(key, definitions)
    }
    return definitions
  }

  async getReportDefinitionsInfo (rulesetId: string): Promise<{ stored: boolean, definitions: ReportDefinitions } | null> {
    if (!(await listRulesets()).some(r => r.id === rulesetId)) return null
    const stored = await findStoredReportDefinitions(rulesetId)
    return { stored: !!stored, definitions: stored ?? builtInReportDefinitions() }
  }

  async previewReportDefinitions (rulesetId: string, input: unknown): Promise<ReportDefinitionsPreview | null> {
    const info = await this.getReportDefinitionsInfo(rulesetId)
    if (!info) return null
    const { definitions, errors } = validateReportDefinitions(input)
    return { errors, changes: definitions ? compareReportDefinitions(info.definitions, definitions) : [] }
  }

  // stored for the ruleset; the calculation and the rankings use them at once
  async saveReportDefinitions (rulesetId: string, input: unknown): Promise<{ applied: boolean, preview: ReportDefinitionsPreview } | null> {
    const preview = await this.previewReportDefinitions(rulesetId, input)
    if (!preview) return null
    const { definitions } = validateReportDefinitions(input)
    if (!definitions) return { applied: false, preview }
    await storeReportDefinitions(rulesetId, definitions)
    _reportDefinitions.delete(rulesetId)
    return { applied: true, preview }
  }

  async previewDefinitions (rulesetId: string, texts: string[]): Promise<DefinitionsPreview | null> {
    return (await previewOrApplyDefinitions(rulesetId, Array.isArray(texts) ? texts : [], false))?.preview ?? null
  }

  // applied completely or not at all; the backend works with the new definitions at once, no restart
  async applyDefinitions (rulesetId: string, texts: string[]): Promise<{ applied: boolean, preview: DefinitionsPreview } | null> {
    const result = await previewOrApplyDefinitions(rulesetId, Array.isArray(texts) ? texts : [], true)
    if (result?.applied) {
      this.resetDefinitions()
      this.getApplicationContext().live.resetDefinitions()
    }
    return result
  }

  async exportDefinitions (rulesetId: string, file: string): Promise<{ fileName: string, csv: string } | null> {
    if (!(DEFINITION_FILES as readonly string[]).includes(file)) return null
    if (!(await listRulesets()).some(r => r.id === rulesetId)) return null
    return { fileName: file, csv: await exportDefinitionFile(rulesetId, file as DefinitionFile) }
  }

  lookupCategory (id: string): Category & Id | null {
    return (_categoriesLookup || {})[id]
  }

  async getCategory (id: string): Promise<(Category & Id) | null> {
    return await getCategoryById(id)
  }

  async getCategoryByName (categoryName: string, rulesetId?: string | null): Promise<(Category & Id) | null> {
    return await getCategoryByCategoryName(categoryName, rulesetId)
  }

  async addCombination (combinationName: string, weightedCategories: WeightedCategory[]) : Promise<Combination & Id | null> {
    // first insert the combination
    const combination = await insertCombination({ combinationName, ...newRecordAttributes() })
    interface C {category: CategoryDAO, weight: number}
    // then retrieve the categories with the given categoryNames
    const categories = await Promise.all(weightedCategories.map(weightedCategory => getCategoryByCategoryName(weightedCategory.categoryName)))
    const categoryWeightPairs = categories.map((category, i) => ({ category, weight: weightedCategories[i].categoryWeight }))
    const filteredCategories = categoryWeightPairs.filter((categoryWeightPair): categoryWeightPair is C => isNotNull(categoryWeightPair.category))
    // then insert the CategoryCombination Objects
    await Promise.all(filteredCategories.map(category => insertCategoryCombination(combination.combinationName, category.category?.categoryName, category.weight)))
    return combination
  }

  async listWeightedCombination (combinationId: string) {
    const categories = keyBy(await listCategories(), 'id')
    const combinations = keyBy(await listCombinations(), 'id')
    const combinationGroups = groupBy(await listCategoryCombinations(), 'combinationId')

    const c = combinationGroups[combinationId]
    const groupedCombination = {
      combinationId,
      combinationName: combinations[combinationId].combinationName,
      categories: c.map(category => {
        return {
          categoryId: category.categoryId,
          categoryName: categories[category.categoryId].categoryName,
          categoryWeight: category.categoryWeight
        }
      })
    }
    return groupedCombination
  }

  async listWeightedCombinations (rulesetId?: string | null) {
    const categories = keyBy(await listCategories(), 'id')
    const combinations = keyBy(await listCombinations(), 'id')
    const combinationGroups = groupBy(await listCategoryCombinations(), 'combinationId')
    const ofRuleset = ([combinationId]: [string, unknown]) => !rulesetId || combinations[combinationId]?.rulesetId === rulesetId
    const groupedCombinations = Object.entries(combinationGroups).filter(ofRuleset).map(([combinationId, c]) => {
      return {
        combinationId,
        combinationName: combinations[combinationId].combinationName,
        categories: c.map(category => {
          return {
            categoryId: category.categoryId,
            categoryName: categories[category.categoryId].categoryName,
            categoryWeight: category.categoryWeight
          }
        })
      }
    })
    return groupedCombinations
  }

  async addJudgingRule (j: JudgingRule) : Promise<JudgingRule & Id> {
    const judgingRule = await insertJudgingRule(j)
    return { ...j, id: judgingRule.id }
  }

  async getJudgingRule (id: string): Promise<(JudgingRule & Id) | null> {
    return await findJudgingRuleById(id)
  }

  async getJudgingRuleByCategoryId (categoryId: string): Promise<(JudgingRule & Id) | null> {
    return await findJudgingRuleByCategoryId(categoryId)
  }

  async addCriteria (c: Criteria) : Promise<Criteria & Id | null> {
    return await insertCriteria(c)
  }

  async listCriteriaByCategoryId (categoryId: string) : Promise<(Criteria & Id)[] | null> {
    return await findCriteriaByCategoryId(categoryId)
  }

  async getCriteria (id: string) : Promise<(Criteria & Id) | null> {
    return await getCriteriaById(id)
  }

  async getCriteriaByCategoryIdAndName (categoryId: string, criteriaName: string) : Promise<(Criteria & Id) | null> {
    return await getCriteriaByCategoryIdAndName(categoryId, criteriaName)
  }

  async listCriteria (): Promise<(Criteria & Id)[] | null> {
    if (_criteriaLookup) {
      return Object.values(_criteriaLookup)
    }
    const c = await listCriteria()
    if (c) {
      _criteriaLookup = c.reduce((memo, it) => {
        memo[it.id] = it
        return memo
      }, {} as {[key: string]: (Criteria & Id)})
    }
    return Object.values((_criteriaLookup || {}))
  }

  lookupCriteria (id: string): Criteria & Id | null {
    return (_criteriaLookup || {})[id]
  }

  async addRawPoint (rp: RawPoint) : Promise<RawPoint & Id> {
    // 0. enhance attributes used for backup&restore
    let enhancedRawPoint: RawPoint = { ...rp }
    if (!rp.tournamentId || !rp.tournamentName || !rp.performanceName) {
      const performance = await this.getApplicationContext().tournament.getPerformance(rp.performanceId)
      if (performance) {
        enhancedRawPoint = { ...enhancedRawPoint, performanceName: performance.performanceName }
        const tournament = await this.getApplicationContext().tournament.getTournament(performance?.tournamentId)
        if (tournament) {
          enhancedRawPoint = { ...enhancedRawPoint, tournamentId: tournament?.id, tournamentName: tournament?.tournamentName }
        }
      }
    }
    // 1. insert the RawPoint request data
    const rawPoint = await insertOrUpdateRawPoint(enhancedRawPoint)
    if (process.env.BACKUP_RAW_DATA) {
      this.backupRawPoint(rawPoint)
    }
    // 2. get all rawPoints for this performance
    const rawPoints = await this.listRawPoints(rawPoint.performanceId)
    // 3. transform rawPoints for calculation request message
    const calculationMessage = await this.prepareCalculationMessage(rawPoint.performanceId, rawPoints, rawPoint.timestamp)
    // 4. do calculation
    if (calculationMessage) {
      await this.getApplicationContext().calculation.calculatePoints(calculationMessage)
    } else {
      // TODO notify about error
      console.error(`could not prepareCalculationMessage for ${JSON.stringify(rawPoint)}`)
    }
    // 5. tell the live view (queue dashboard, display) that this judge has submitted
    if (enhancedRawPoint.tournamentId) {
      this.getApplicationContext().live.onRawPoint({
        tournamentId: enhancedRawPoint.tournamentId,
        performanceId: rawPoint.performanceId,
        judgeId: rawPoint.judgeId,
        judgeName: rawPoint.judgeName,
        criteriaId: rawPoint.criteriaId,
        subCriteriaPoints: rawPoint.subCriteriaPoints,
        timestamp: rawPoint.timestamp
      })
    }
    // 6. return rawPoints with id. Note: the calculation result is stored within the calculate method, but not returned there
    return { ...enhancedRawPoint, id: rawPoint.id }
  }

  backupRawPoint (rp: RawPoint) {
    // don't await
    backupRawPoint(rp)
  }

  async importRawPoints (rawPoints: RawPoint[]): Promise<boolean> {
    // used for restore
    try {
      for (const rawPoint of rawPoints) {
        // 1. get all RawPoint FK (foreign key) entities, in order to update the ids
        const tournament = await this.getApplicationContext().tournament.getTournamentByName(rawPoint.tournamentName)
        if (!tournament) {
          return false
        }
        const performance = await this.getApplicationContext().tournament.getPerformanceByName(tournament.id, rawPoint.performanceName)
        if (!performance) {
          return false
        }
        // 2. insertOrUpdate the RawPoints with the new FK IDs
        await insertOrUpdateRawPoint({
          tournamentId: tournament.id,
          tournamentName: tournament.tournamentName,
          performanceId: performance.id,
          performanceName: performance.performanceName,
          // not used currently
          tournamentJudgeId: rawPoint.tournamentJudgeId,
          // fixed ids
          criteriaId: rawPoint.criteriaId,
          subCriteriaPoints: rawPoint.subCriteriaPoints,
          // fixed id
          judgeId: rawPoint.judgeId,
          judgeName: rawPoint.judgeName,
          judge: rawPoint.judge
        })
      }
    } catch (error) {
      return false
    } finally {
      this.getApplicationContext().live.invalidate()
    }
    return true
  }

  async getRawPoint (id: string) : Promise<(RawPoint & Id) | null> {
    return await getRawPointById(id)
  }

  async getRawPointForJudge (performanceId: string, judgeId: string, criteriaId: string) : Promise<(RawPoint & Id) | null> {
    return await getRawPoint(performanceId, judgeId, criteriaId)
  }

  async listRawPoints (performanceId: string): Promise<(RawPoint & Id)[]> {
    return await findRawPoints({ performanceId })
  }

  async removeRawPoints (performanceId: string): Promise<boolean> {
    try {
      await deleteRawPointsForPerformance(performanceId)
      this.getApplicationContext().live.invalidate()
      return true
    } catch (error) {
      return false
    }
  }

  async removeRawPoint (id: string): Promise<boolean> {
    try {
      await deleteRawPoint(id)
      this.getApplicationContext().live.invalidate()
      return true
    } catch (error) {
      return false
    }
  }

  async prepareCalculationMessage (performanceId: string, rawPoints: RawPoint[], inputTimestamp: Date | null) {
    const performance = await this.getApplicationContext().tournament.getPerformance(performanceId)
    if (!performance) return null

    const category = await this.getCategory(performance.categoryId)
    if (!category) return null

    const judgingRule = await this.getJudgingRuleByCategoryId(category.id)
    if (!judgingRule) return null

    await this.listCriteria()

    const groupedCriteria = rawPoints.reduce((memo, rawPoint) => {
      const criteria = this.lookupCriteria(rawPoint.criteriaId)
      if (criteria) {
        memo[criteria.criteriaName] = memo[criteria.criteriaName] ?? {}
        memo[criteria.criteriaName].criteriaId = rawPoint.criteriaId
        memo[criteria.criteriaName].criteriaName = criteria.criteriaName
        memo[criteria.criteriaName].criteriaWeight = criteria.criteriaWeight
        // the calculation building blocks the definition names for this criteria
        Object.assign(memo[criteria.criteriaName], criteriaRuleFields(criteria))
        memo[criteria.criteriaName].judges = memo[criteria.criteriaName].judges ?? []
        memo[criteria.criteriaName].judges.push({
          judgeId: rawPoint.judgeId || rawPoint.tournamentJudgeId,
          judgeName: rawPoint.judgeName || rawPoint.judge.judgeName,
          subCriteriaPoints: withSubCriteriaRules(rawPoint.subCriteriaPoints, criteria.subCriteriaDefinition)
        })
        memo[criteria.criteriaName].calculatedAggregatedCriteriaPoints = undefined
      }

      return memo
    }, {} as CalculationJudgeCriteriaGroup)

    const calculationMessage: CalculationPointsInput = {
      tournamentId: performance.tournamentId,
      performanceId,
      disqualified: performance.disqualified === true,
      performerId: performance.performerId,
      categoryId: category.id,
      categoryName: category.categoryName,
      judgingRulId: judgingRule.id,
      judgingRuleName: judgingRule.judgingRuleName,
      timestamp: inputTimestamp ? inputTimestamp.toISOString() : undefined,
      judgeCriteria: groupedCriteria,
      complete: undefined,
      calculatedTimestamp: undefined,
      calculatedCategoryPoints: 0
    }
    return calculationMessage
  }
}
