// The calculation building blocks a criteria definition names (master-data/Criteria.csv, see engine.ts),
// in the shape the engine reads them from the calculation message.

export interface CriteriaRuleFields {
  criteriaAggregation?: string
  criteriaTolerance?: number
  criteriaRounding?: string
}

// only what the definition says: a criteria without rules gives an empty object and is calculated by its name as before
export function criteriaRuleFields (criteria: unknown): CriteriaRuleFields {
  const c = (criteria || {}) as { criteriaAggregation?: string | null, criteriaTolerance?: number | null, criteriaRounding?: string | null }
  const fields: CriteriaRuleFields = {}
  if (c.criteriaAggregation) fields.criteriaAggregation = c.criteriaAggregation
  if (typeof c.criteriaTolerance === 'number') fields.criteriaTolerance = c.criteriaTolerance
  if (c.criteriaRounding) fields.criteriaRounding = c.criteriaRounding
  return fields
}

// The rule how the values of a judge are combined belongs to the sub criteria definition on the server.
// Values come from the judge device (RawPoint); the rule is taken from the definition, whatever the device sent.
export function withSubCriteriaRules<T extends { [subCriteriaName: string]: unknown }> (subCriteriaPoints: T, subCriteriaDefinition: unknown): T {
  const definition = (subCriteriaDefinition || {}) as { [subCriteriaName: string]: { subCriteriaAggregation?: string } }
  if (!subCriteriaPoints || typeof subCriteriaPoints !== 'object') return subCriteriaPoints
  const result: { [subCriteriaName: string]: unknown } = {}
  for (const [name, point] of Object.entries(subCriteriaPoints)) {
    const rule = definition[name]?.subCriteriaAggregation
    result[name] = rule && point && typeof point === 'object' ? { ...(point as object), subCriteriaAggregation: rule } : point
  }
  return result as T
}

// Which result of a category is the better one: 'desc' the higher (points, counted jumps), 'asc' the lower (times).
// It is named in the definition of the category (Category.csv rankingDirection); empty means the higher wins.
export type RankingDirection = 'asc' | 'desc'

export function rankingDirection (category: unknown): RankingDirection {
  return (category as { rankingDirection?: string | null } | null | undefined)?.rankingDirection === 'asc' ? 'asc' : 'desc'
}

// true: a is a better result than b
export function isBetterResult (a: number, b: number, direction: RankingDirection): boolean {
  return direction === 'asc' ? a < b : a > b
}

// the best of some results (undefined: none)
export function bestResult<T> (items: T[], value: (item: T) => number, direction: RankingDirection): T | undefined {
  let best: T | undefined
  for (const item of items) {
    if (best === undefined || isBetterResult(value(item), value(best), direction)) best = item
  }
  return best
}
