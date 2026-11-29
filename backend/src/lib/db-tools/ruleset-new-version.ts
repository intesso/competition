/* eslint-disable camelcase */
// Creates a new version of the ruleset the csv files are (RULESET_NAME, RULESET_VERSION in backend/.env):
//
//   npm run ruleset:new-version -- <version>        e.g. npm run ruleset:new-version -- 2027
//
// The judging rules, criteria, categories and combinations of the current version are copied into the new version
// with ids of their own, and these ids are written into src/lib/db-migrations/master-data/*.csv. From then on the
// csv files are the new version: change them and run `npm run db:update`. The old version stays in the database
// as it was, for the tournaments that were judged by it. Set RULESET_VERSION in backend/.env to the new version.
import '../../../dotenv'
import { readFileSync, writeFileSync } from 'fs'
import { resolve } from 'path'
import { v4 as uuidv4 } from 'uuid'
import { Category, CategoryCombination, Combination, Criteria, db, JudgingRule, Ruleset, sql } from '../db/database'
import { getCsvRuleset } from './update-db'

const masterData = resolve(__dirname, '../db-migrations/master-data')
const CSV_FILES = ['JudgingRule.csv', 'Category.csv', 'Criteria.csv', 'Combination.csv']

export async function createRulesetVersion (rulesetVersion: string) {
  const ids = new Map<string, string>()
  const newId = (id: string) => {
    if (!ids.has(id)) ids.set(id, uuidv4())
    return ids.get(id) as string
  }
  const result = await db.tx(async (tx) => {
    const source = await getCsvRuleset(tx)
    const sourceRow = await Ruleset(tx).findOne({ id: source.id })
    if (await Ruleset(tx).findOne({ rulesetName: source.rulesetName, rulesetVersion })) {
      throw new Error(`the ruleset "${source.rulesetName}" version "${rulesetVersion}" exists already`)
    }
    const now = new Date()
    const audit = { createdAt: now, createdBy: null, updatedAt: null, updatedBy: null }
    // new tournaments are judged by the new version from now on
    await tx.query(sql`UPDATE "Ruleset" SET "current" = false WHERE "current"`)
    const [target] = await Ruleset(tx).insert({ id: uuidv4(), organiserId: sourceRow?.organiserId ?? null, rulesetName: source.rulesetName, rulesetVersion, current: true, ...audit })

    // the report definitions of the version, if it has some of its own
    if (((await tx.query(sql`SELECT to_regclass('"ReportDefinition"') AS t`)) as { t: string | null }[])[0].t) {
      await tx.query(sql`
        INSERT INTO "ReportDefinition" ("rulesetId", "definitions", "createdAt")
        SELECT ${target.id}, "definitions", ${now} FROM "ReportDefinition" WHERE "rulesetId" = ${source.id}
      `)
    }

    const judgingRules = await JudgingRule(tx).find({ rulesetId: source.id }).all()
    const categories = await Category(tx).find({ rulesetId: source.id }).all()
    const combinations = await Combination(tx).find({ rulesetId: source.id }).all()
    for (const r of judgingRules) await JudgingRule(tx).insert({ ...r, id: newId(r.id), rulesetId: target.id, ...audit })
    let criteriaCount = 0
    for (const r of judgingRules) {
      for (const c of await Criteria(tx).find({ judgingRuleId: r.id }).all()) {
        await Criteria(tx).insert({ ...c, id: newId(c.id), judgingRuleId: newId(r.id), ...audit })
        criteriaCount++
      }
    }
    for (const c of categories) await Category(tx).insert({ ...c, id: newId(c.id), judgingRuleId: newId(c.judgingRuleId), rulesetId: target.id, ...audit })
    for (const c of combinations) await Combination(tx).insert({ ...c, id: newId(c.id), rulesetId: target.id, ...audit })
    let weightCount = 0
    for (const c of combinations) {
      for (const cc of await CategoryCombination(tx).find({ combinationId: c.id }).all()) {
        await CategoryCombination(tx).insert({ ...cc, categoryId: newId(cc.categoryId), combinationId: newId(c.id), ...audit })
        weightCount++
      }
    }
    return {
      from: `${source.rulesetName} version ${source.rulesetVersion}`,
      to: `${target.rulesetName} version ${target.rulesetVersion}`,
      judgingRules: judgingRules.length,
      criteria: criteriaCount,
      categories: categories.length,
      combinations: combinations.length,
      categoryWeights: weightCount
    }
  })

  // the csv files are the new version from now on: same content, new ids
  let replaced = 0
  for (const file of CSV_FILES) {
    const path = resolve(masterData, file)
    const before = readFileSync(path, 'utf8')
    const after = before.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (id) => {
      const mapped = ids.get(id.toLowerCase()) ?? ids.get(id)
      if (mapped) replaced++
      return mapped ?? id
    })
    if (after !== before) writeFileSync(path, after)
  }
  return { ...result, idsWrittenToCsv: replaced }
}

if (require.main === module) {
  const version = (process.argv[2] || '').trim()
  if (!version) {
    console.error('usage: npm run ruleset:new-version -- <version>')
    process.exit(1)
  }
  createRulesetVersion(version)
    .then((result) => {
      console.log('new version of the ruleset:', result)
      console.log(`Set RULESET_VERSION=${version} in backend/.env and restart the backend. Tournaments that exist stay with their version.`)
    })
    .catch((err) => { console.error(err); process.exitCode = 1 })
    .finally(() => db.dispose())
}
