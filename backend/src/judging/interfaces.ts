import { RulesetTestResult } from './rulesetTests'
import { ReportDefinitions, ReportDefinitionsChange } from './reportDefinitions'
import { DefinitionsPreview } from './definitions'
import { IGetApplicationContext } from '../../applicationContext'
import { CalculationPointsInput } from '../calculation/interfaces'
import { Id } from '../lib/common'
import {
  JudgingRule as JudgingRuleDAO,
  Criteria as CriteriaDAO,
  RawPoint as RawPointDAO,
  Category as CategoryDAO,
  Combination as CombinationDAO
} from '../lib/db/__generated__'

// Domain Types
export type JudgingRuleId = { judgingRuleId: string };
export type CategoryName = { categoryName: string };
export type PerformanceId = { performanceId: string };
export type CriteriaId = { criteriaId: string };
export type TournamentJudgeId = { tournamentJudgeId?: string | null };
export type CategoryWeight = { categoryWeight: number };
export type WeightedCategory = CategoryName & CategoryWeight;
export type Category = CategoryDAO;
export type Combination = Omit<CombinationDAO, 'id' | 'updatedAt' | 'updatedBy' | 'createdAt' | 'createdBy'>;
export type JudgingRule = Omit<JudgingRuleDAO, 'id' | 'updatedAt' | 'updatedBy' | 'createdAt' | 'createdBy'>;
export type Criteria = Omit<
  JudgingRuleId & Omit<CriteriaDAO, 'id' | 'updatedAt' | 'updatedBy' | 'createdAt' | 'createdBy' | 'judgingRuleId'>,
  'id'
>;
export type RawPoint = Omit<
  PerformanceId &
    TournamentJudgeId &
    CriteriaId &
    Omit<
      RawPointDAO,
      | 'id'
      | 'updatedAt'
      | 'updatedBy'
      | 'createdAt'
      | 'createdBy'
      | 'performanceId'
      | 'criteriaId'
      | 'tournamentJudgeId'
    >,
  'id'
>;

export type WeightedCombination = {
  combinationId: string
  combinationName: string
  categories: {
    categoryId: string
    categoryName: string
    categoryWeight: number
  }[]
};

export interface RulesetTestRun {
  // what is wrong with the file; the tests that could be read are run anyway
  errors: string[]
  results: RulesetTestResult[]
  passed: number
  failed: number
  unchecked: number
}

export interface ReportDefinitionsPreview {
  // why the file cannot be stored; empty: it can
  errors: string[]
  // the entries that differ from what is used now, per part
  changes: ReportDefinitionsChange[]
}

// One version of the judging rules, criteria, categories and combinations of an organiser.
export interface RulesetInfo {
  id: string
  organiserId: string | null
  rulesetName: string
  rulesetVersion: string
  // the ruleset new tournaments are judged by
  current?: boolean
}

export interface RulesetInput {
  rulesetName?: string
  rulesetVersion?: string
  organiserId?: string | null
  // true: new tournaments are judged by this ruleset from now on
  current?: boolean
}

// Interfaces (Ports)
export interface IJudgingRuleContext extends IGetApplicationContext {
  addCategory: (category: Omit<Category, 'id'>) => Promise<Category | null>
  // rulesetId: only the categories of that ruleset (the ruleset of a tournament)
  listCategories: (rulesetId?: string | null) => Promise<(Category & Id)[] | null>
  listWeightedCombination: (combinationId: string) => Promise<WeightedCombination>
  listWeightedCombinations: (rulesetId?: string | null) => Promise<WeightedCombination[]>
  getCategory: (id: string) => Promise<(Category & Id) | null>
  // a name is unique within a ruleset; without one the category of the current ruleset is meant
  getCategoryByName: (categoryName: string, rulesetId?: string | null) => Promise<(Category & Id) | null>
  listRulesets: () => Promise<RulesetInfo[]>
  getCurrentRuleset: () => Promise<RulesetInfo | null>
  updateRuleset: (id: string, input: RulesetInput) => Promise<RulesetInfo | null>
  // the definitions were changed in the database: read them again
  resetDefinitions: () => void
  // csv files of the definitions (see definitions.ts): what they change, and applying them
  previewDefinitions: (rulesetId: string, texts: string[]) => Promise<DefinitionsPreview | null>
  applyDefinitions: (rulesetId: string, texts: string[]) => Promise<{ applied: boolean, preview: DefinitionsPreview } | null>
  exportDefinitions: (rulesetId: string, file: string) => Promise<{ fileName: string, csv: string } | null>
  // tests of a ruleset per category (see rulesetTests.ts): the text of a JSON or csv file with test cases
  runRulesetTests: (rulesetId: string, text: string) => Promise<RulesetTestRun | null>
  getRulesetTestTemplate: (rulesetId: string) => Promise<string | null>
  // the report definitions of a ruleset (see reportDefinitions.ts); rulesetId null: the ones built into the program
  getReportDefinitions: (rulesetId: string | null) => Promise<ReportDefinitions>
  getReportDefinitionsInfo: (rulesetId: string) => Promise<{ stored: boolean, definitions: ReportDefinitions } | null>
  previewReportDefinitions: (rulesetId: string, input: unknown) => Promise<ReportDefinitionsPreview | null>
  saveReportDefinitions: (rulesetId: string, input: unknown) => Promise<{ applied: boolean, preview: ReportDefinitionsPreview } | null>
  addCombination: (
    combinationName: string,
    weightedCategories: WeightedCategory[]
  ) => Promise<(Combination & Id) | null>
  addJudgingRule: (judgingRule: JudgingRule) => Promise<JudgingRule & Id>
  getJudgingRuleByCategoryId: (categoryId: string) => Promise<(JudgingRule & Id) | null>
  getJudgingRule: (id: string) => Promise<(JudgingRule & Id) | null>
  addCriteria: (criteria: Criteria) => Promise<(Criteria & Id) | null>
  listCriteriaByCategoryId: (categoryId: string) => Promise<(Criteria & Id)[] | null>
  getCriteriaByCategoryIdAndName: (categoryId: string, criteriaName: string) => Promise<(Criteria & Id) | null>
  getCriteria: (id: string) => Promise<(Criteria & Id) | null>
  listCriteria: () => Promise<(Criteria & Id)[] | null>
  addRawPoint: (rawPoint: RawPoint) => Promise<(RawPoint & Id) | null>
  importRawPoints: (rawPoints: RawPoint[]) => Promise<boolean>
  removeRawPoint: (id: string) => Promise<boolean>
  removeRawPoints: (performanceId: string) => Promise<boolean>
  getRawPoint: (id: string) => Promise<(RawPoint & Id) | null>
  getRawPointForJudge: (performanceId: string, judgeId: string, criteriaId: string) => Promise<(RawPoint & Id) | null>
  listRawPoints: (performanceId: string) => Promise<(RawPoint & Id)[]>
  prepareCalculationMessage: (
    performanceId: string,
    rawPoints: RawPoint[],
    inputTimestamp: Date | null
  ) => Promise<CalculationPointsInput | null>
}
