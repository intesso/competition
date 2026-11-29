/* eslint-disable camelcase */
import { Category, CategoryCombination, Combination, Criteria, db, JudgingRule, RawPoint, Ruleset } from '../lib/db/database'
import { Category_InsertParameters, Combination_InsertParameters, Criteria_InsertParameters, JudgingRule_InsertParameters, RawPoint_InsertParameters } from '../lib/db/__generated__'
import { isNotNull, newRecordAttributes } from '../lib/common'
import { promises as fs } from 'fs'
import { resolve } from 'path'

let backupPath = ''

// Ruleset: one version of the judging rules, criteria, categories and combinations of an organiser.
// Their names are unique within a ruleset; a tournament is judged by one ruleset.
export async function listRulesets () {
  return await Ruleset(db).find().orderByAsc('createdAt').all()
}

export async function getRulesetById (id: string) {
  return await Ruleset(db).findOne({ id })
}

export async function updateRuleset (id: string, change: { rulesetName?: string, rulesetVersion?: string, organiserId?: string | null }) {
  const [updated] = await Ruleset(db).update({ id }, { ...change, updatedAt: new Date() })
  return updated
}

// The ruleset new tournaments are judged by: the one named in backend/.env (RULESET_NAME, RULESET_VERSION),
// else the newest. null: a database without rulesets (not updated yet).
export async function getCurrentRuleset () {
  const rulesets = await listRulesets()
  const rulesetName = (process.env.RULESET_NAME || '').trim()
  const rulesetVersion = (process.env.RULESET_VERSION || '').trim()
  const named = rulesets.filter(r => (!rulesetName || r.rulesetName === rulesetName) && (!rulesetVersion || r.rulesetVersion === rulesetVersion))
  return (rulesetName || rulesetVersion ? named[named.length - 1] : undefined) ?? rulesets[rulesets.length - 1] ?? null
}

// a name is unique within a ruleset: without a ruleset the row of the current ruleset is meant
async function oneByName<T extends { rulesetId: string | null }> (rows: T[], rulesetId?: string | null): Promise<T | null> {
  if (rulesetId) return rows.find(r => r.rulesetId === rulesetId) ?? null
  if (rows.length <= 1) return rows[0] ?? null
  const current = await getCurrentRuleset()
  return rows.find(r => r.rulesetId === current?.id) ?? rows[0]
}

async function defaultRulesetId (rulesetId: string | null | undefined) {
  return rulesetId ?? (await getCurrentRuleset())?.id ?? null
}

// Category
export async function insertCategory (category: Omit<Category_InsertParameters, 'id'>) {
  const [insertedCategory] = await Category(db).insert({ ...category, rulesetId: await defaultRulesetId(category.rulesetId), ...newRecordAttributes() })
  return insertedCategory
}

export async function listCategories () {
  return await Category(db).find().all()
}

export async function getCategoryByCategoryName (categoryName: string, rulesetId?: string | null) {
  return await oneByName(await Category(db).find({ categoryName }).all(), rulesetId)
}

export async function getCategoryById (id: string) {
  return await Category(db).findOne({ id })
}

export async function findCategoriesByCombinationName (combinationName: string) {
  const combination = await findCombinationByCombinationName(combinationName)
  if (!combination) return null
  const categoryCombinations = await CategoryCombination(db).find({ combinationId: combination.id }).all()

  const categories = await Promise.all(categoryCombinations.map(cc => getCategoryById(cc.categoryId)))
  return categories.filter(isNotNull)
}

// Combination
export async function insertCombination (combination: Omit<Combination_InsertParameters, 'id'>) {
  const [insertedCombination] = await Combination(db).insert({ ...combination, rulesetId: await defaultRulesetId(combination.rulesetId), ...newRecordAttributes() })
  return insertedCombination
}

export async function findCombinationByCombinationName (combinationName: string, rulesetId?: string | null) {
  return await oneByName(await Combination(db).find({ combinationName }).all(), rulesetId)
}

export async function findCombinationById (id: string) {
  return await Combination(db).findOne({ id })
}

export async function listCombinations () {
  return await Combination(db).find().all()
}

// CategoryCombination
export async function insertCategoryCombination (combinationName: string, categoryName: string, categoryWeight: number, rulesetId?: string | null) {
  const combination = await findCombinationByCombinationName(combinationName, rulesetId)
  const category = await getCategoryByCategoryName(categoryName, rulesetId ?? combination?.rulesetId)
  if (!combination || !category) return null
  const [insertedCombination] = await CategoryCombination(db).insert({ categoryId: category.id, combinationId: combination.id, categoryWeight, createdAt: new Date() })
  return insertedCombination
}

export async function findCategoryCombinationByNames (combinationName: string, categoryName: string, rulesetId?: string | null) {
  const combination = await findCombinationByCombinationName(combinationName, rulesetId)
  const category = await getCategoryByCategoryName(categoryName, rulesetId ?? combination?.rulesetId)
  if (!combination || !category) return null
  return await CategoryCombination(db).findOne({ categoryId: category.id, combinationId: combination.id })
}

export async function listCategoryCombinations () {
  return await CategoryCombination(db).find().all()
}

// JudgingRule
export async function insertJudgingRule (judgingRule: Omit<JudgingRule_InsertParameters, 'id'>) {
  const [insertedJudgingRule] = await JudgingRule(db).insert({ ...judgingRule, rulesetId: await defaultRulesetId(judgingRule.rulesetId), ...newRecordAttributes() })
  return insertedJudgingRule
}

export async function findJudgingRuleById (id: string) {
  return await JudgingRule(db).findOne({ id })
}

export async function findJudgingRuleByName (judgingRuleName: string, rulesetId?: string | null) {
  return await oneByName(await JudgingRule(db).find({ judgingRuleName }).all(), rulesetId)
}

export async function findJudgingRuleByCategoryId (categoryId: string) {
  const category = await Category(db).findOne({ id: categoryId })
  if (!category) return null
  return await JudgingRule(db).findOne({ id: category.judgingRuleId })
}

// Criteria
export async function insertCriteria (criteria: Omit<Criteria_InsertParameters, 'id'>) {
  const [insertedCriteria] = await Criteria(db).insert({ ...criteria, ...newRecordAttributes() })
  return insertedCriteria
}

export async function findCriteriaByCriteriaJudgingRuleAndCriteriaName (judgingRuleName: string, criteriaName: string, rulesetId?: string | null) {
  const judgingRule = await findJudgingRuleByName(judgingRuleName, rulesetId)
  if (!judgingRule) return null

  return await Criteria(db).findOne({ criteriaName, judgingRuleId: judgingRule.id })
}

export async function findCriteriaByCategoryId (categoryId: string) {
  const category = await Category(db).findOne({ id: categoryId })
  if (!category) return null
  const judgingRule = await JudgingRule(db).findOne({ id: category.judgingRuleId })
  if (!judgingRule) return null

  return await Criteria(db).find({ judgingRuleId: judgingRule.id }).all()
}

export async function getCriteriaByCategoryIdAndName (categoryId: string, criteriaName: string) {
  const category = await Category(db).findOne({ id: categoryId })
  if (!category) return null
  const judgingRule = await JudgingRule(db).findOne({ id: category.judgingRuleId })
  if (!judgingRule) return null

  return await Criteria(db).findOne({ judgingRuleId: judgingRule?.id, criteriaName })
}

export async function getCriteriaById (id: string) {
  return await Criteria(db).findOne({ id })
}

export async function listCriteria () {
  return await Criteria(db).find().all()
}

// RawPoint
export async function insertRawPoint (rawPoint: Omit<RawPoint_InsertParameters, 'id'>) {
  const [insertedRawPoint] = await RawPoint(db).insert({ ...rawPoint, ...newRecordAttributes() })
  return insertedRawPoint
}

export async function insertOrUpdateRawPoint (rawPoint: Omit<RawPoint_InsertParameters, 'id'>) {
  const foundRawPoints = await getRawPoint(rawPoint.performanceId, rawPoint.judgeId, rawPoint.criteriaId)
  if (foundRawPoints) {
    const [updatedRawPoints] = await RawPoint(db).update(
      { performanceId: rawPoint.performanceId, judgeId: rawPoint.judgeId, criteriaId: rawPoint.criteriaId },
      { ...foundRawPoints, ...rawPoint, updatedAt: new Date() })
    return updatedRawPoints
  }
  return await insertRawPoint(rawPoint)
}

export async function getRawPointById (id: string) {
  return await RawPoint(db).findOne({ id })
}

export async function getRawPoint (performanceId: string, judgeId: string, criteriaId: string) {
  return await RawPoint(db).findOne({ performanceId, judgeId, criteriaId })
}

export async function findRawPoints (rawPoints: Partial<RawPoint_InsertParameters>) {
  return await RawPoint(db).find({ ...rawPoints }).all()
}

export async function deleteRawPointsForPerformance (performanceId: string) {
  return await RawPoint(db).delete({ performanceId })
}

export async function deleteRawPoint (id: string) {
  return await RawPoint(db).delete({ id })
}

export async function backupRawPoint (rp: Omit<RawPoint_InsertParameters, 'id'>) {
  await initializeBackup()
  const fileName = generateFilename()
  fs.writeFile(resolve(backupPath, fileName), JSON.stringify(rp, null, 2), { encoding: 'utf8' })
    .then(() => console.log(`backupRawPoint written: ${fileName}`))
    .catch((err) => console.error(`backupRawPoint ERROR: ${fileName}, ${err.message}`))
}

async function initializeBackup () {
  if (backupPath || !process.env.BACKUP_RAW_DATA) {
    return true
  }
  const path = resolve(process.env.BACKUP_RAW_DATA)
  await fs.mkdir(path, { recursive: true })
  backupPath = path
}

function generateFilename () {
  const now = (Date.now()).toString().padStart(24, '0')
  const rand = (Math.random() * 100000).toFixed(0).padStart(5, '0')
  return `${now}-${rand}.json`
}
