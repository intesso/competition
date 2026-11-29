// Managing the definitions of a ruleset (judging rules, criteria, categories, combinations) in the administration:
// csv files are read with a preview of what they change, applied completely or not at all, and exported again.
// The csv files have the format of src/lib/db-migrations/master-data/*.csv and go through the same code as
// `npm run db:update` (src/lib/db-tools/update-db.ts): the preview is that update, rolled back.
import { Queryable } from '@databases/pg'
import { readCsv } from '../lib/db/csv-import'
import { db, sql } from '../lib/db/database'
import { applyDefinitionFiles, DefinitionFile, DefinitionFiles, Row } from '../lib/db-tools/update-db'

export type DefinitionKind = 'judgingRules' | 'criteria' | 'categories' | 'combinations' | 'categoryWeights'

export interface DefinitionChange {
  kind: DefinitionKind
  // what the row is called, e.g. the name of the category
  name: string
  // what is different: field -> stored value and new value (empty for a new row)
  changes: { field: string, from: string, to: string }[]
}

export interface DefinitionsPreview {
  // the files that were recognised by their columns
  files: DefinitionFile[]
  // why the files cannot be applied; empty: they can
  errors: string[]
  added: DefinitionChange[]
  changed: DefinitionChange[]
  // stored rows that the given files do not hold: they stay as they are (nothing is deleted)
  notInFiles: { kind: DefinitionKind, name: string }[]
  unchanged: number
}

interface Snapshot { [kind: string]: { [key: string]: { name: string, values: { [field: string]: unknown } } } }

const IGNORED = ['createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'rulesetId']

// which csv file a text is, told by its columns
export function recogniseDefinitionFile (header: string[]): DefinitionFile | null {
  const has = (column: string) => header.includes(column)
  if (has('combinationId') && has('categoryWeight')) return 'Combination.csv'
  if (has('subCriteriaName') && has('criteriaName')) return 'Criteria.csv'
  if (has('categoryName') && has('judgingRuleId')) return 'Category.csv'
  if (has('judgingRuleName') && has('id')) return 'JudgingRule.csv'
  return null
}

export function parseDefinitionTexts (texts: string[]): { files: DefinitionFiles, errors: string[] } {
  const files: DefinitionFiles = {}
  const errors: string[] = []
  texts.forEach((text, i) => {
    let rows: Row[]
    try {
      rows = readCsv<Row[]>(String(text ?? '').replace(/^\uFEFF/, ''))
    } catch (error) {
      errors.push(`file ${i + 1} is not a csv file: ${error instanceof Error ? error.message : error}`)
      return
    }
    if (!rows.length) {
      errors.push(`file ${i + 1} holds no rows`)
      return
    }
    const file = recogniseDefinitionFile(Object.keys(rows[0]))
    if (!file) errors.push(`file ${i + 1} is none of JudgingRule.csv, Category.csv, Criteria.csv, Combination.csv (columns: ${Object.keys(rows[0]).slice(0, 6).join(', ')} …)`)
    else if (files[file]) errors.push(`${file} was given twice`)
    else files[file] = rows
  })
  return { files, errors }
}

const show = (value: unknown) => (value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value))

async function snapshot (q: Queryable, rulesetId: string): Promise<Snapshot> {
  const result: Snapshot = { judgingRules: {}, criteria: {}, categories: {}, combinations: {}, categoryWeights: {} }
  const fill = (kind: DefinitionKind, rows: { [column: string]: unknown }[], key: (r: { [column: string]: unknown }) => string, name: (r: { [column: string]: unknown }) => string) => {
    for (const r of rows) {
      const values = Object.fromEntries(Object.entries(r).filter(([field]) => !IGNORED.includes(field) && !field.startsWith('_')))
      result[kind][key(r)] = { name: name(r), values }
    }
  }
  fill('judgingRules', await q.query(sql`SELECT * FROM "JudgingRule" WHERE "rulesetId" = ${rulesetId}`), r => String(r.id), r => String(r.judgingRuleName))
  fill('criteria', await q.query(sql`
    SELECT c.*, j."judgingRuleName" AS "_judgingRuleName" FROM "Criteria" c JOIN "JudgingRule" j ON j.id = c."judgingRuleId" WHERE j."rulesetId" = ${rulesetId}
  `), r => String(r.id), r => `${r._judgingRuleName} / ${r.criteriaName}`)
  fill('categories', await q.query(sql`SELECT * FROM "Category" WHERE "rulesetId" = ${rulesetId}`), r => String(r.id), r => String(r.categoryName))
  fill('combinations', await q.query(sql`SELECT * FROM "Combination" WHERE "rulesetId" = ${rulesetId}`), r => String(r.id), r => String(r.combinationName))
  fill('categoryWeights', await q.query(sql`
    SELECT cc."categoryId", cc."combinationId", cc."categoryWeight", co."combinationName" AS "_combinationName", c."categoryName" AS "_categoryName"
    FROM "CategoryCombination" cc JOIN "Combination" co ON co.id = cc."combinationId" JOIN "Category" c ON c.id = cc."categoryId"
    WHERE co."rulesetId" = ${rulesetId}
  `), r => `${r.combinationId}|${r.categoryId}`, r => `${r._combinationName} / ${r._categoryName}`)
  return result
}

// the sub criteria of a criteria are compared one by one, so a change names the sub criteria
function flatten (values: { [field: string]: unknown }): { [field: string]: string } {
  const flat: { [field: string]: string } = {}
  for (const [field, value] of Object.entries(values)) {
    if (field === 'subCriteriaDefinition' && value && typeof value === 'object') {
      for (const [sub, definition] of Object.entries(value as { [sub: string]: { [key: string]: unknown } })) {
        for (const [key, v] of Object.entries(definition ?? {})) {
          if (key !== 'subCriteriaName') flat[`${sub}.${key}`] = show(v)
        }
      }
    } else {
      flat[field] = show(value)
    }
  }
  return flat
}

function ids (files: DefinitionFiles): { [kind: string]: Set<string> | undefined } {
  const set = (rows: Row[] | undefined, key: (r: Row) => string) => (rows ? new Set(rows.map(key)) : undefined)
  return {
    judgingRules: set(files['JudgingRule.csv'], r => r.id),
    criteria: set(files['Criteria.csv'], r => r.Id || r.id),
    categories: set(files['Category.csv'], r => r.id),
    combinations: set(files['Combination.csv'], r => r.combinationId),
    categoryWeights: set(files['Combination.csv'], r => `${r.combinationId}|${r.categoryId}`)
  }
}

class Rollback extends Error {}

// Applies the files within a transaction and fills the preview with what that changed. A wrong value throws.
export async function applyDefinitionsInTransaction (tx: Queryable, ruleset: { id: string, rulesetName: string, rulesetVersion: string }, files: DefinitionFiles, preview: DefinitionsPreview) {
  const before = await snapshot(tx, ruleset.id)
  await applyDefinitionFiles(tx, ruleset, files)
  const after = await snapshot(tx, ruleset.id)
  const given = ids(files)
  for (const kind of Object.keys(after) as DefinitionKind[]) {
    for (const [key, row] of Object.entries(after[kind])) {
      const old = before[kind][key]
      const now = flatten(row.values)
      if (!old) {
        preview.added.push({ kind, name: row.name, changes: [] })
        continue
      }
      const was = flatten(old.values)
      const changes = [...new Set([...Object.keys(was), ...Object.keys(now)])]
        .filter(field => (was[field] ?? '') !== (now[field] ?? ''))
        .map(field => ({ field, from: was[field] ?? '', to: now[field] ?? '' }))
      if (changes.length) preview.changed.push({ kind, name: row.name, changes })
      else if (given[kind]?.has(key)) preview.unchanged++
    }
    const inFiles = given[kind]
    if (inFiles) {
      for (const [key, row] of Object.entries(before[kind])) {
        if (!inFiles.has(key)) preview.notInFiles.push({ kind, name: row.name })
      }
    }
  }
}

// What the csv files change in the definitions of a ruleset. apply false: only tell, nothing is changed.
export async function previewOrApplyDefinitions (rulesetId: string, texts: string[], apply: boolean): Promise<{ applied: boolean, preview: DefinitionsPreview } | null> {
  const [ruleset] = (await db.query(sql`SELECT id, "rulesetName", "rulesetVersion" FROM "Ruleset" WHERE id = ${rulesetId}`)) as { id: string, rulesetName: string, rulesetVersion: string }[]
  if (!ruleset) return null
  const { files, errors } = parseDefinitionTexts(texts)
  const preview: DefinitionsPreview = { files: Object.keys(files) as DefinitionFile[], errors, added: [], changed: [], notInFiles: [], unchanged: 0 }
  if (!preview.files.length && !errors.length) errors.push('no file was given')
  if (errors.length) return { applied: false, preview }

  let applied = false
  try {
    await db.tx(async (tx) => {
      await applyDefinitionsInTransaction(tx, ruleset, files, preview)
      if (!apply) throw new Rollback()
      applied = true
    })
  } catch (error) {
    if (!(error instanceof Rollback)) {
      // a wrong value: the update stopped there, nothing is changed
      preview.added = []
      preview.changed = []
      preview.notInFiles = []
      preview.unchanged = 0
      errors.push(error instanceof Error ? error.message : String(error))
    }
  }
  return { applied, preview }
}

const csvCell = (value: unknown) => {
  const s = show(value)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const csv = (header: string[], rows: unknown[][]) => [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'

// The stored definitions of a ruleset as a csv file in the format they are read in.
export async function exportDefinitionFile (rulesetId: string, file: DefinitionFile): Promise<string> {
  if (file === 'JudgingRule.csv') {
    const rows = (await db.query(sql`SELECT * FROM "JudgingRule" WHERE "rulesetId" = ${rulesetId} ORDER BY "judgingRuleName"`)) as Row[]
    return csv(['id', 'judgingRuleName', 'judgingRuleDescription'], rows.map(r => [r.id, r.judgingRuleName, r.judgingRuleDescription]))
  }
  if (file === 'Category.csv') {
    const rows = (await db.query(sql`
      SELECT c.*, j."judgingRuleName" FROM "Category" c JOIN "JudgingRule" j ON j.id = c."judgingRuleId" WHERE c."rulesetId" = ${rulesetId} ORDER BY c."categoryName"
    `)) as { [column: string]: unknown }[]
    const columns = ['id', 'judgingRuleId', 'judgingRuleName', 'competition', 'group', 'level', 'type', 'discipline', 'categoryName', 'durationSeconds', 'sectionSeconds', 'soundFile', 'soundStartSeconds', 'rankingDirection', 'resultUnit', 'attributes']
    return csv(columns, rows.map(r => columns.map(c => r[c])))
  }
  if (file === 'Combination.csv') {
    const rows = (await db.query(sql`
      SELECT cc."combinationId", co."combinationName", cc."categoryId", c."categoryName", cc."categoryWeight"
      FROM "CategoryCombination" cc JOIN "Combination" co ON co.id = cc."combinationId" JOIN "Category" c ON c.id = cc."categoryId"
      WHERE co."rulesetId" = ${rulesetId} ORDER BY co."combinationName", c."categoryName"
    `)) as { [column: string]: unknown }[]
    const columns = ['combinationId', 'combinationName', 'categoryId', 'categoryName', 'categoryWeight']
    return csv(columns, rows.map(r => columns.map(c => r[c])))
  }
  // one row per sub criteria; the columns of the criteria itself repeat on every row
  const rows = (await db.query(sql`
    SELECT c.*, j."judgingRuleName" FROM "Criteria" c JOIN "JudgingRule" j ON j.id = c."judgingRuleId" WHERE j."rulesetId" = ${rulesetId} ORDER BY j."judgingRuleName", c."criteriaName"
  `)) as { [column: string]: unknown }[]
  const header = ['Id', 'judgingRuleId', 'judgingRuleName', 'criteriaName', 'criteriaDescription', 'criteriaWeight', 'subCriteriaName', 'subCriteriaDescription', 'subCriteriaWeight', 'subCriteriaValueType', 'subCriteriaRangeFrom', 'subCriteriaRangeTo', 'subCriteriaStep', 'criteriaUiLayout', 'subCriteriaUiPosition', 'criteriaAggregation', 'criteriaTolerance', 'criteriaRounding', 'subCriteriaAggregation']
  const lines: unknown[][] = []
  for (const r of rows) {
    const subs = Object.values((r.subCriteriaDefinition ?? {}) as { [name: string]: { [key: string]: unknown } })
    for (const sub of subs) {
      lines.push([
        r.id, r.judgingRuleId, r.judgingRuleName, r.criteriaName, r.criteriaDescription, r.criteriaWeight,
        sub.subCriteriaName, sub.subCriteriaDescription, sub.subCriteriaWeight, sub.valueType, sub.rangeStart, sub.rangeEnd, sub.step,
        r.criteriaUiLayout, sub.uiPosition, r.criteriaAggregation, r.criteriaTolerance, r.criteriaRounding, sub.subCriteriaAggregation
      ])
    }
  }
  return csv(header, lines)
}
