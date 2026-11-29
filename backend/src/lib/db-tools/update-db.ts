/* eslint-disable camelcase */
// Brings an existing database up to date without dropping it:
//   1. creates the tables and columns that were added after the initial setup (idempotent SQL files)
//   2. updates the master data from src/lib/db-migrations/master-data/*.csv by id: existing rows are updated,
//      new rows (e.g. a new category or criteria) are inserted, nothing is deleted. The csv files are one version
//      of a ruleset, named in backend/.env by RULESET_NAME and RULESET_VERSION (default: "Regelwerk", "1").
//      A new version has ids of its own: `npm run ruleset:new-version -- <version>` creates it and writes the ids
//      into the csv files.
//   3. loads the record list of the organiser, if RECORDS_FILE names one (see competition-records.ts)
//
//   npm run db:update
//
// Restart the backend afterwards (it keeps categories and criteria in memory).
import '../../../dotenv'
import { readCsv } from '../db/csv-import'
import { optionalInteger, optionalNumber, requiredNumber } from '../csv'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { v4 as uuidv4 } from 'uuid'
import { Queryable } from '@databases/pg'
import { db, sql } from '../db/database'
import { applyCompetitionRecords } from './competition-records'
import { applySchemaUpdates, migrations } from './schema'

export type Row = { [column: string]: string }

// The csv files of the definitions, as rows. A file that is not given is left out: its part of the definitions
// stays as it is.
export const DEFINITION_FILES = ['JudgingRule.csv', 'Category.csv', 'Criteria.csv', 'Combination.csv'] as const
export type DefinitionFile = typeof DEFINITION_FILES[number]
export type DefinitionFiles = Partial<Record<DefinitionFile, Row[]>>

export function readDefinitionFiles (): DefinitionFiles {
  return Object.fromEntries(DEFINITION_FILES.map(file => [file, readCsv<Row[]>(readFileSync(resolve(migrations, 'master-data', file), 'utf8'))]))
}

const text = (value: string | undefined) => (value === undefined || value.trim() === '' ? null : value.trim())
function parseByType (valueType: string, input: string, where: string) {
  if (valueType === 'integer' || valueType === 'int') return optionalInteger(input, where)
  if (valueType === 'number' || valueType === 'float') return optionalNumber(input, where)
  return input
}

const AGGREGATIONS = ['average', 'bandwidth']
const ROUNDINGS = ['ceil', 'decimal1']
const SUB_AGGREGATIONS = ['sum', 'max']
const RANKING_DIRECTIONS = ['desc', 'asc']
// free attributes of a category: a JSON object in the csv column "attributes", e.g. {"ageClass":"U16"}
function attributes (value: string | undefined, where: string) {
  if (text(value) === null) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(value as string)
  } catch (error) {
    throw new Error(`${where}: "${value}" is not JSON`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${where}: "${value}" is not a JSON object`)
  return JSON.stringify(parsed)
}
function oneOf (value: string | null, allowed: string[], where: string) {
  if (value !== null && !allowed.includes(value)) throw new Error(`${where}: "${value}" is not one of ${allowed.join(', ')}`)
  return value
}

export const DEFAULT_RULESET_NAME = 'Regelwerk'
export const DEFAULT_RULESET_VERSION = '1'

export interface RulesetRow { id: string, rulesetName: string, rulesetVersion: string }

// The version of the ruleset the csv files are. It is created for a database that has no ruleset yet; the
// definitions and tournaments from before there were rulesets go into it.
export async function getCsvRuleset (q: Queryable): Promise<RulesetRow> {
  const rulesetName = (process.env.RULESET_NAME || '').trim() || DEFAULT_RULESET_NAME
  const rulesetVersion = (process.env.RULESET_VERSION || '').trim() || DEFAULT_RULESET_VERSION
  const all = (await q.query(sql`SELECT id, "rulesetName", "rulesetVersion" FROM "Ruleset" ORDER BY "createdAt"`)) as RulesetRow[]
  let ruleset = all.find(r => r.rulesetName === rulesetName && r.rulesetVersion === rulesetVersion)
  if (!ruleset && all.length === 1 && all[0].rulesetName === DEFAULT_RULESET_NAME && all[0].rulesetVersion === DEFAULT_RULESET_VERSION) {
    // the ruleset created with the default name gets the configured name
    await q.query(sql`UPDATE "Ruleset" SET "rulesetName" = ${rulesetName}, "rulesetVersion" = ${rulesetVersion}, "updatedAt" = ${new Date()} WHERE id = ${all[0].id}`)
    ruleset = { id: all[0].id, rulesetName, rulesetVersion }
  }
  if (!ruleset && all.length > 0) {
    throw new Error(`there is no ruleset "${rulesetName}" version "${rulesetVersion}" (RULESET_NAME, RULESET_VERSION in backend/.env). ` +
      `Existing: ${all.map(r => `"${r.rulesetName}" version "${r.rulesetVersion}"`).join(', ')}. A new version is created with: npm run ruleset:new-version -- <version>`)
  }
  if (!ruleset) {
    ruleset = { id: uuidv4(), rulesetName, rulesetVersion }
    // the first ruleset of a database is the current one
    await q.query(sql`INSERT INTO "Ruleset" (id, "rulesetName", "rulesetVersion", "createdAt", "current") VALUES (${ruleset.id}, ${rulesetName}, ${rulesetVersion}, ${new Date()}, true)`)
  }
  await q.query(sql`UPDATE "JudgingRule" SET "rulesetId" = ${ruleset.id} WHERE "rulesetId" IS NULL`)
  await q.query(sql`UPDATE "Category" SET "rulesetId" = ${ruleset.id} WHERE "rulesetId" IS NULL`)
  await q.query(sql`UPDATE "Combination" SET "rulesetId" = ${ruleset.id} WHERE "rulesetId" IS NULL`)
  await q.query(sql`UPDATE "Tournament" SET "rulesetId" = ${ruleset.id} WHERE "rulesetId" IS NULL`)
  return ruleset
}

// The ids of the csv files must not belong to another version: that version would be changed, and with it the
// tournaments that were judged by it.
async function checkIds (q: Queryable, ruleset: RulesetRow, files: DefinitionFiles) {
  const ids = (file: DefinitionFile, column: string) => [...new Set((files[file] ?? []).map(r => r[column] || r.Id).filter(Boolean))]
  const foreign = [
    ...(await q.query(sql`SELECT 'JudgingRule.csv' AS file, id FROM "JudgingRule" WHERE id = ANY(${ids('JudgingRule.csv', 'id')}::uuid[]) AND "rulesetId" <> ${ruleset.id}`)),
    ...(await q.query(sql`SELECT 'Category.csv' AS file, id FROM "Category" WHERE id = ANY(${ids('Category.csv', 'id')}::uuid[]) AND "rulesetId" <> ${ruleset.id}`)),
    ...(await q.query(sql`SELECT 'Combination.csv' AS file, id FROM "Combination" WHERE id = ANY(${ids('Combination.csv', 'combinationId')}::uuid[]) AND "rulesetId" <> ${ruleset.id}`))
  ] as { file: string, id: string }[]
  if (foreign.length) {
    throw new Error(`${foreign.length} ids of the csv files belong to another version than "${ruleset.rulesetName}" version "${ruleset.rulesetVersion}" ` +
      `(e.g. ${foreign[0].file} ${foreign[0].id}). Set RULESET_VERSION in backend/.env to the version the csv files are, ` +
      'or create a new version with ids of its own: npm run ruleset:new-version -- <version>')
  }
  const criteria = (await q.query(sql`
    SELECT c.id FROM "Criteria" c JOIN "JudgingRule" j ON j.id = c."judgingRuleId"
    WHERE c.id = ANY(${ids('Criteria.csv', 'id')}::uuid[]) AND j."rulesetId" <> ${ruleset.id}
  `)) as { id: string }[]
  if (criteria.length) throw new Error(`${criteria.length} criteria of Criteria.csv belong to another version than "${ruleset.rulesetName}" version "${ruleset.rulesetVersion}" (e.g. ${criteria[0].id})`)
}

// after the update: what belongs together is in the same ruleset
async function checkReferences (q: Queryable, ruleset: RulesetRow) {
  const wrong = (await q.query(sql`
    SELECT 'category ' || c."categoryName" || ': its judging rule is not part of this ruleset' AS problem
    FROM "Category" c JOIN "JudgingRule" j ON j.id = c."judgingRuleId"
    WHERE c."rulesetId" = ${ruleset.id} AND j."rulesetId" IS DISTINCT FROM ${ruleset.id}
    UNION ALL
    SELECT 'combination ' || co."combinationName" || ': the category ' || c."categoryName" || ' is not part of this ruleset'
    FROM "CategoryCombination" cc JOIN "Combination" co ON co.id = cc."combinationId" JOIN "Category" c ON c.id = cc."categoryId"
    WHERE co."rulesetId" = ${ruleset.id} AND c."rulesetId" IS DISTINCT FROM ${ruleset.id}
  `)) as { problem: string }[]
  if (wrong.length) throw new Error(wrong.map(w => w.problem).slice(0, 10).join('; '))
}

async function updateJudgingRules (q: Queryable, rulesetId: string, rows: Row[]) {
  for (const r of rows) {
    await q.query(sql`
      INSERT INTO "JudgingRule" (id, "judgingRuleName", "judgingRuleDescription", "createdAt", "rulesetId")
      VALUES (${r.id}, ${r.judgingRuleName}, ${text(r.judgingRuleDescription)}, ${new Date()}, ${rulesetId})
      ON CONFLICT (id) DO UPDATE SET
        "judgingRuleName" = EXCLUDED."judgingRuleName", "judgingRuleDescription" = EXCLUDED."judgingRuleDescription", "updatedAt" = ${new Date()}
    `)
  }
  return rows.length
}

async function updateCategories (q: Queryable, rulesetId: string, rows: Row[]) {
  for (const r of rows) {
    const where = `Category.csv ${r.categoryName}`
    const rankingDirection = oneOf(text(r.rankingDirection), RANKING_DIRECTIONS, `${where} rankingDirection`)
    await q.query(sql`
      INSERT INTO "Category" (id, "judgingRuleId", "categoryName", "competition", "group", "level", "type", "discipline",
        "durationSeconds", "sectionSeconds", "soundFile", "soundStartSeconds", "createdAt", "rulesetId",
        "rankingDirection", "resultUnit", "attributes")
      VALUES (${r.id}, ${r.judgingRuleId}, ${r.categoryName}, ${text(r.competition)}, ${text(r.group)}, ${text(r.level)}, ${text(r.type)}, ${text(r.discipline)},
        ${optionalNumber(r.durationSeconds, `${where} durationSeconds`)}, ${optionalNumber(r.sectionSeconds, `${where} sectionSeconds`)}, ${text(r.soundFile)}, ${optionalNumber(r.soundStartSeconds, `${where} soundStartSeconds`)}, ${new Date()}, ${rulesetId},
        ${rankingDirection}, ${text(r.resultUnit)}, ${attributes(r.attributes, `${where} attributes`)}::jsonb)
      ON CONFLICT (id) DO UPDATE SET
        "rankingDirection" = EXCLUDED."rankingDirection", "resultUnit" = EXCLUDED."resultUnit", "attributes" = EXCLUDED."attributes",
        "judgingRuleId" = EXCLUDED."judgingRuleId", "categoryName" = EXCLUDED."categoryName", "competition" = EXCLUDED."competition",
        "group" = EXCLUDED."group", "level" = EXCLUDED."level", "type" = EXCLUDED."type", "discipline" = EXCLUDED."discipline",
        "durationSeconds" = EXCLUDED."durationSeconds", "sectionSeconds" = EXCLUDED."sectionSeconds",
        "soundFile" = EXCLUDED."soundFile", "soundStartSeconds" = EXCLUDED."soundStartSeconds", "updatedAt" = ${new Date()}
    `)
  }
  return rows.length
}

// one csv row per sub criteria; the columns of the criteria itself repeat on every row (same grouping as 0002-insert-master-data.ts)
async function updateCriteria (q: Queryable, rows: Row[]) {
  const byCriteria = new Map<string, Row[]>()
  for (const r of rows) {
    const id = r.Id || r.id
    byCriteria.set(id, [...(byCriteria.get(id) || []), r])
  }
  for (const [id, group] of byCriteria) {
    const first = group[0]
    const where = `Criteria.csv ${first.judgingRuleName}/${first.criteriaName}`
    const subCriteriaDefinition = group.reduce((memo, r) => {
      const subCriteriaAggregation = oneOf(text(r.subCriteriaAggregation), SUB_AGGREGATIONS, `${where}/${r.subCriteriaName} subCriteriaAggregation`)
      memo[r.subCriteriaName] = {
        subCriteriaName: r.subCriteriaName,
        subCriteriaDescription: r.subCriteriaDescription,
        subCriteriaWeight: optionalNumber(r.subCriteriaWeight, `${where}/${r.subCriteriaName} subCriteriaWeight`),
        valueType: r.subCriteriaValueType,
        rangeStart: parseByType(r.subCriteriaValueType, r.subCriteriaRangeFrom, `${where}/${r.subCriteriaName} subCriteriaRangeFrom`),
        rangeEnd: parseByType(r.subCriteriaValueType, r.subCriteriaRangeTo, `${where}/${r.subCriteriaName} subCriteriaRangeTo`),
        step: optionalInteger(r.subCriteriaStep, `${where}/${r.subCriteriaName} subCriteriaStep`),
        uiPosition: r.subCriteriaUiPosition,
        // only written when the definition says something, so sub criteria without it look as before
        ...(subCriteriaAggregation ? { subCriteriaAggregation } : {})
      }
      return memo
    }, {} as { [subCriteriaName: string]: unknown })
    const aggregation = oneOf(text(first.criteriaAggregation), AGGREGATIONS, `${where} criteriaAggregation`)
    const rounding = oneOf(text(first.criteriaRounding), ROUNDINGS, `${where} criteriaRounding`)
    const tolerance = optionalNumber(first.criteriaTolerance, `${where} criteriaTolerance`)
    if (tolerance !== null && tolerance < 0) throw new Error(`${where} criteriaTolerance: "${first.criteriaTolerance}" is below 0`)
    const criteriaWeight = requiredNumber(first.criteriaWeight, `${where} criteriaWeight`)
    await q.query(sql`
      INSERT INTO "Criteria" (id, "judgingRuleId", "criteriaName", "criteriaDescription", "criteriaWeight", "criteriaUiLayout",
        "subCriteriaDefinition", "criteriaAggregation", "criteriaTolerance", "criteriaRounding", "createdAt")
      VALUES (${id}, ${first.judgingRuleId}, ${first.criteriaName}, ${first.criteriaDescription}, ${criteriaWeight},
        ${text(first.criteriaUiLayout)}, ${JSON.stringify(subCriteriaDefinition)}::jsonb, ${aggregation}, ${tolerance}, ${rounding}, ${new Date()})
      ON CONFLICT (id) DO UPDATE SET
        "judgingRuleId" = EXCLUDED."judgingRuleId", "criteriaName" = EXCLUDED."criteriaName", "criteriaDescription" = EXCLUDED."criteriaDescription",
        "criteriaWeight" = EXCLUDED."criteriaWeight", "criteriaUiLayout" = EXCLUDED."criteriaUiLayout",
        "subCriteriaDefinition" = EXCLUDED."subCriteriaDefinition", "criteriaAggregation" = EXCLUDED."criteriaAggregation",
        "criteriaTolerance" = EXCLUDED."criteriaTolerance", "criteriaRounding" = EXCLUDED."criteriaRounding", "updatedAt" = ${new Date()}
    `)
  }
  return byCriteria.size
}

async function updateCombinations (q: Queryable, rulesetId: string, rows: Row[]) {
  const combinations = new Map(rows.map(r => [r.combinationId, r.combinationName]))
  for (const [id, name] of combinations) {
    await q.query(sql`
      INSERT INTO "Combination" (id, "combinationName", "createdAt", "rulesetId") VALUES (${id}, ${name}, ${new Date()}, ${rulesetId})
      ON CONFLICT (id) DO UPDATE SET "combinationName" = EXCLUDED."combinationName", "updatedAt" = ${new Date()}
    `)
  }
  for (const r of rows) {
    const categoryWeight = requiredNumber(r.categoryWeight, `Combination.csv ${r.combinationName} categoryWeight`)
    await q.query(sql`
      INSERT INTO "CategoryCombination" ("categoryId", "combinationId", "categoryWeight", "createdAt")
      VALUES (${r.categoryId}, ${r.combinationId}, ${categoryWeight}, ${new Date()})
      ON CONFLICT ("categoryId", "combinationId") DO UPDATE SET "categoryWeight" = EXCLUDED."categoryWeight", "updatedAt" = ${new Date()}
    `)
  }
  return combinations.size
}

// Brings the definitions of a ruleset up to date from the rows of the csv files: rows are updated by their id,
// new ones are inserted, nothing is deleted. Call it within a transaction: a wrong value throws, and the
// transaction leaves the definitions as they were.
export async function applyDefinitionFiles (q: Queryable, ruleset: RulesetRow, files: DefinitionFiles) {
  await checkIds(q, ruleset, files)
  const counts = {
    ruleset: `${ruleset.rulesetName} version ${ruleset.rulesetVersion}`,
    judgingRules: await updateJudgingRules(q, ruleset.id, files['JudgingRule.csv'] ?? []),
    categories: await updateCategories(q, ruleset.id, files['Category.csv'] ?? []),
    criteria: await updateCriteria(q, files['Criteria.csv'] ?? []),
    combinations: await updateCombinations(q, ruleset.id, files['Combination.csv'] ?? [])
  }
  await checkReferences(q, ruleset)
  return counts
}

export async function updateDatabase () {
  await applySchemaUpdates(db)
  // everything or nothing: a wrong value in a csv file leaves the master data as it was
  const counts = await db.tx(async (tx) => await applyDefinitionFiles(tx, await getCsvRuleset(tx), readDefinitionFiles()))
  console.log('master data updated:', counts)
  await applyCompetitionRecords()
}

if (require.main === module) {
  updateDatabase()
    .catch((err) => { console.error(err); process.exitCode = 1 })
    .finally(() => db.dispose())
}
