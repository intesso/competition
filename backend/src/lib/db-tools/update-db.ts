/* eslint-disable camelcase */
// Brings an existing database up to date without dropping it:
//   1. creates the tables and columns that were added after the initial setup (idempotent SQL files)
//   2. updates the master data from src/lib/db-migrations/master-data/*.csv by id: existing rows are updated,
//      new rows (e.g. a new category or criteria) are inserted, nothing is deleted
//   3. loads the record list of the organiser, if RECORDS_FILE names one (see competition-records.ts)
//
//   npm run db:update
//
// Restart the backend afterwards (it keeps categories and criteria in memory).
import '../../../dotenv'
import { readCsv } from '../db/csv-import'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { Queryable } from '@databases/pg'
import { db, sql } from '../db/database'
import { applyCompetitionRecords } from './competition-records'

const migrations = resolve(__dirname, '../db-migrations')
const IDEMPOTENT_SQL = ['0004-competition-record.sql', '0005-live-display.sql', '0006-live-screen.sql', '0007-calculation-rules-and-times.sql', '0008-organisations-and-record-lists.sql']

type Row = { [column: string]: string }

function readMasterData (file: string): Row[] {
  return readCsv<Row[]>(readFileSync(resolve(migrations, 'master-data', file), 'utf8'))
}

const text = (value: string | undefined) => (value === undefined || value.trim() === '' ? null : value.trim())
const number = (value: string | undefined) => (text(value) === null ? null : parseFloat(value as string))
function parseByType (valueType: string, input: string) {
  if (valueType === 'integer' || valueType === 'int') return parseInt(input)
  if (valueType === 'number' || valueType === 'float') return parseFloat(input)
  return input
}

const AGGREGATIONS = ['average', 'bandwidth']
const ROUNDINGS = ['ceil', 'decimal1']
const SUB_AGGREGATIONS = ['sum', 'max']
function oneOf (value: string | null, allowed: string[], where: string) {
  if (value !== null && !allowed.includes(value)) throw new Error(`${where}: "${value}" is not one of ${allowed.join(', ')}`)
  return value
}

async function updateJudgingRules (q: Queryable) {
  const rows = readMasterData('JudgingRule.csv')
  for (const r of rows) {
    await q.query(sql`
      INSERT INTO "JudgingRule" (id, "judgingRuleName", "judgingRuleDescription", "createdAt")
      VALUES (${r.id}, ${r.judgingRuleName}, ${text(r.judgingRuleDescription)}, ${new Date()})
      ON CONFLICT (id) DO UPDATE SET
        "judgingRuleName" = EXCLUDED."judgingRuleName", "judgingRuleDescription" = EXCLUDED."judgingRuleDescription", "updatedAt" = ${new Date()}
    `)
  }
  return rows.length
}

async function updateCategories (q: Queryable) {
  const rows = readMasterData('Category.csv')
  for (const r of rows) {
    await q.query(sql`
      INSERT INTO "Category" (id, "judgingRuleId", "categoryName", "competition", "group", "level", "type", "discipline",
        "durationSeconds", "sectionSeconds", "soundFile", "soundStartSeconds", "createdAt")
      VALUES (${r.id}, ${r.judgingRuleId}, ${r.categoryName}, ${r.competition}, ${r.group}, ${r.level}, ${r.type}, ${r.discipline},
        ${number(r.durationSeconds)}, ${number(r.sectionSeconds)}, ${text(r.soundFile)}, ${number(r.soundStartSeconds)}, ${new Date()})
      ON CONFLICT (id) DO UPDATE SET
        "judgingRuleId" = EXCLUDED."judgingRuleId", "categoryName" = EXCLUDED."categoryName", "competition" = EXCLUDED."competition",
        "group" = EXCLUDED."group", "level" = EXCLUDED."level", "type" = EXCLUDED."type", "discipline" = EXCLUDED."discipline",
        "durationSeconds" = EXCLUDED."durationSeconds", "sectionSeconds" = EXCLUDED."sectionSeconds",
        "soundFile" = EXCLUDED."soundFile", "soundStartSeconds" = EXCLUDED."soundStartSeconds", "updatedAt" = ${new Date()}
    `)
  }
  return rows.length
}

// one csv row per sub criteria; the columns of the criteria itself repeat on every row (same grouping as 0002-insert-master-data.ts)
async function updateCriteria (q: Queryable) {
  const rows = readMasterData('Criteria.csv')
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
        subCriteriaWeight: parseFloat(r.subCriteriaWeight),
        valueType: r.subCriteriaValueType,
        rangeStart: parseByType(r.subCriteriaValueType, r.subCriteriaRangeFrom),
        rangeEnd: parseByType(r.subCriteriaValueType, r.subCriteriaRangeTo),
        step: parseInt(r.subCriteriaStep),
        uiPosition: r.subCriteriaUiPosition,
        // only written when the definition says something, so sub criteria without it look as before
        ...(subCriteriaAggregation ? { subCriteriaAggregation } : {})
      }
      return memo
    }, {} as { [subCriteriaName: string]: unknown })
    const aggregation = oneOf(text(first.criteriaAggregation), AGGREGATIONS, `${where} criteriaAggregation`)
    const rounding = oneOf(text(first.criteriaRounding), ROUNDINGS, `${where} criteriaRounding`)
    const tolerance = number(first.criteriaTolerance)
    if (tolerance !== null && !(tolerance >= 0)) throw new Error(`${where} criteriaTolerance: "${first.criteriaTolerance}" is not a number`)
    await q.query(sql`
      INSERT INTO "Criteria" (id, "judgingRuleId", "criteriaName", "criteriaDescription", "criteriaWeight", "criteriaUiLayout",
        "subCriteriaDefinition", "criteriaAggregation", "criteriaTolerance", "criteriaRounding", "createdAt")
      VALUES (${id}, ${first.judgingRuleId}, ${first.criteriaName}, ${first.criteriaDescription}, ${parseFloat(first.criteriaWeight)},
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

async function updateCombinations (q: Queryable) {
  const rows = readMasterData('Combination.csv')
  const combinations = new Map(rows.map(r => [r.combinationId, r.combinationName]))
  for (const [id, name] of combinations) {
    await q.query(sql`
      INSERT INTO "Combination" (id, "combinationName", "createdAt") VALUES (${id}, ${name}, ${new Date()})
      ON CONFLICT (id) DO UPDATE SET "combinationName" = EXCLUDED."combinationName", "updatedAt" = ${new Date()}
    `)
  }
  for (const r of rows) {
    await q.query(sql`
      INSERT INTO "CategoryCombination" ("categoryId", "combinationId", "categoryWeight", "createdAt")
      VALUES (${r.categoryId}, ${r.combinationId}, ${parseFloat(r.categoryWeight)}, ${new Date()})
      ON CONFLICT ("categoryId", "combinationId") DO UPDATE SET "categoryWeight" = EXCLUDED."categoryWeight", "updatedAt" = ${new Date()}
    `)
  }
  return combinations.size
}

export async function updateDatabase () {
  for (const file of IDEMPOTENT_SQL) {
    await db.query(sql.file(resolve(migrations, file)))
  }
  // everything or nothing: a wrong value in a csv file leaves the master data as it was
  const counts = await db.tx(async (tx) => ({
    judgingRules: await updateJudgingRules(tx),
    categories: await updateCategories(tx),
    criteria: await updateCriteria(tx),
    combinations: await updateCombinations(tx)
  }))
  console.log('master data updated:', counts)
  await applyCompetitionRecords()
}

if (require.main === module) {
  updateDatabase()
    .catch((err) => { console.error(err); process.exitCode = 1 })
    .finally(() => db.dispose())
}
