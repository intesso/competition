// The report definitions of a ruleset as data: what the rankings are called and how they are ordered, and what
// the calculation of the combination ranks needs (combinationPriority, combinationMixed).
// They are stored per ruleset (table ReportDefinition) and managed in the administration as one JSON file. A
// ruleset without stored definitions uses the ones built into the program (frontend/src/lib/reportDefinitions.ts).
import * as builtIn from '../../build/reportDefinitions'
import { Queryable } from '@databases/pg'
import { db, sql } from '../lib/db/database'

// name -> text
type Lookup = { [key: string]: string }
// name of a ranking -> column or category -> position
type Order = { [name: string]: { [key: string]: number } }
// group -> mixed category -> the categories whose points it holds
type Mixed = { [group: string]: { [mixedCategory: string]: string[] } }

export interface ReportDefinitions {
  reportAttributes: Lookup
  criteriaNames: Lookup
  categoryTitles: Lookup
  categoryNames: Lookup
  combinationNames: Lookup
  categoryOrder: Order
  combinationOrder: Order
  combinationPriority: Order
  combinationMixed: Mixed
}

const LOOKUPS = ['reportAttributes', 'criteriaNames', 'categoryTitles', 'categoryNames', 'combinationNames'] as const
const ORDERS = ['categoryOrder', 'combinationOrder', 'combinationPriority'] as const
export const REPORT_DEFINITION_PARTS = [...LOOKUPS, ...ORDERS, 'combinationMixed'] as const
export type ReportDefinitionPart = typeof REPORT_DEFINITION_PARTS[number]

export function builtInReportDefinitions (): ReportDefinitions {
  // a copy: the definitions of the program are never changed
  return JSON.parse(JSON.stringify(Object.fromEntries(REPORT_DEFINITION_PARTS.map(part => [part, (builtIn as unknown as { [part: string]: unknown })[part]]))))
}

const isObject = (value: unknown): value is { [key: string]: unknown } => !!value && typeof value === 'object' && !Array.isArray(value)

// The definitions out of a JSON file, and what is wrong with it.
export function validateReportDefinitions (input: unknown): { definitions: ReportDefinitions | null, errors: string[] } {
  const errors: string[] = []
  if (!isObject(input)) return { definitions: null, errors: ['the file is not a JSON object'] }
  for (const part of REPORT_DEFINITION_PARTS) {
    if (!isObject(input[part])) errors.push(`${part} is missing or not an object`)
  }
  for (const part of Object.keys(input)) {
    if (!(REPORT_DEFINITION_PARTS as readonly string[]).includes(part)) errors.push(`${part} is not a part of the report definitions`)
  }
  if (errors.length) return { definitions: null, errors }

  for (const part of LOOKUPS) {
    for (const [key, value] of Object.entries(input[part] as object)) {
      if (typeof value !== 'string') errors.push(`${part}.${key} is not a text`)
    }
  }
  for (const part of ORDERS) {
    for (const [name, order] of Object.entries(input[part] as object)) {
      if (!isObject(order)) {
        errors.push(`${part}.${name} is not an object`)
        continue
      }
      for (const [key, position] of Object.entries(order)) {
        if (typeof position !== 'number' || !Number.isFinite(position)) errors.push(`${part}.${name}.${key} is not a number`)
      }
    }
  }
  for (const [group, mixed] of Object.entries(input.combinationMixed as object)) {
    if (!isObject(mixed)) {
      errors.push(`combinationMixed.${group} is not an object`)
      continue
    }
    for (const [category, categories] of Object.entries(mixed)) {
      if (!Array.isArray(categories) || categories.some(c => typeof c !== 'string')) errors.push(`combinationMixed.${group}.${category} is not a list of category names`)
    }
  }
  return errors.length ? { definitions: null, errors: errors.slice(0, 50) } : { definitions: input as unknown as ReportDefinitions, errors: [] }
}

export interface ReportDefinitionsChange {
  part: ReportDefinitionPart
  added: string[]
  removed: string[]
  changed: string[]
}

// which entries of each part differ (an entry of an order is one ranking)
export function compareReportDefinitions (stored: ReportDefinitions, next: ReportDefinitions): ReportDefinitionsChange[] {
  const result: ReportDefinitionsChange[] = []
  for (const part of REPORT_DEFINITION_PARTS) {
    const before = stored[part] as { [key: string]: unknown }
    const after = next[part] as { [key: string]: unknown }
    const added = Object.keys(after).filter(key => !(key in before))
    const removed = Object.keys(before).filter(key => !(key in after))
    const changed = Object.keys(after).filter(key => key in before && JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    if (added.length || removed.length || changed.length) result.push({ part, added, removed, changed })
  }
  return result
}

export async function findStoredReportDefinitions (rulesetId: string, q: Queryable = db): Promise<ReportDefinitions | null> {
  const [row] = (await q.query(sql`SELECT "definitions" FROM "ReportDefinition" WHERE "rulesetId" = ${rulesetId}`)) as { definitions: ReportDefinitions }[]
  return row?.definitions ?? null
}

export async function storeReportDefinitions (rulesetId: string, definitions: ReportDefinitions, q: Queryable = db): Promise<void> {
  const now = new Date()
  await q.query(sql`
    INSERT INTO "ReportDefinition" ("rulesetId", "definitions", "createdAt") VALUES (${rulesetId}, ${JSON.stringify(definitions)}::jsonb, ${now})
    ON CONFLICT ("rulesetId") DO UPDATE SET "definitions" = EXCLUDED."definitions", "updatedAt" = ${now}
  `)
}
