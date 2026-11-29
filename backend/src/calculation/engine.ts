/* eslint-disable @typescript-eslint/no-explicit-any */
// Calculation engine (in-process). Replaces the Node-RED flow `backend/engine/flows_competition.json`.
//
// The three calculation steps are the function nodes of that flow. Where the flow decided by the NAME of a
// criteria or sub criteria which rule applies, the rule is now a building block the definition can name
// (master-data/Criteria.csv); without it the name decides exactly as before:
//
//   step 1, per judge       subCriteriaAggregation   sum | max           (default: max for "count…Try", else sum)
//   step 2, per criteria    criteriaAggregation      average | bandwidth (default: bandwidth for "speed" and "tripleUnders")
//                           criteriaTolerance        number              (default: 5)
//                           criteriaRounding         ceil | decimal1     (default: ceil for "speed" and "tripleUnders")
//   step 3, per category    weighted sum of the criteria (criteriaWeight), one decimal
//
// test/golden-master/engine.test.ts checks the engine against answers recorded from the running Node-RED engine
// and against the code of the Node-RED function nodes themselves.
//
// Request/response handling mirrors the Node-RED HTTP endpoint POST /api/engine/calculations/points:
// the input is JSON-serialised like the HTTP request, the result like the HTTP response
// (so e.g. NaN becomes null and undefined properties disappear, exactly as before).

export type SubCriteriaAggregation = 'sum' | 'max'
export type CriteriaAggregation = 'average' | 'bandwidth'
export type CriteriaRounding = 'ceil' | 'decimal1'

export interface CriteriaRules {
  aggregation: CriteriaAggregation
  tolerance: number
  rounding: CriteriaRounding
}

// How the values of one judge are combined: all added up, or only the highest counts (best try).
export function resolveSubCriteriaAggregation (subCriteria: any): SubCriteriaAggregation {
  if (subCriteria.subCriteriaAggregation === 'sum' || subCriteria.subCriteriaAggregation === 'max') {
    return subCriteria.subCriteriaAggregation
  }
  // as the Node-RED flow decided: special case for singleTripleUnder, only take the highest value
  const name = subCriteria.subCriteriaName
  return name.startsWith('count') && name.endsWith('Try') ? 'max' : 'sum'
}

// How the judges of a criteria are combined and rounded.
export function resolveCriteriaRules (criteria: any): CriteriaRules {
  // as the Node-RED flow decided
  const isSpeedDiscipline = criteria.criteriaName === 'speed' || criteria.criteriaName === 'tripleUnders'
  const aggregation = criteria.criteriaAggregation === 'average' || criteria.criteriaAggregation === 'bandwidth'
    ? criteria.criteriaAggregation
    : (isSpeedDiscipline ? 'bandwidth' : 'average')
  const tolerance = typeof criteria.criteriaTolerance === 'number' && Number.isFinite(criteria.criteriaTolerance) && criteria.criteriaTolerance >= 0
    ? criteria.criteriaTolerance
    : 5
  const rounding = criteria.criteriaRounding === 'ceil' || criteria.criteriaRounding === 'decimal1'
    ? criteria.criteriaRounding
    : (isSpeedDiscipline ? 'ceil' : 'decimal1')
  return { aggregation, tolerance, rounding }
}

// --- step 1: Node-RED function node "calculate(Sub)CriteriaPoints" ---
export function calculateSubCriteriaPoints (msg: any) {
  const judgeCriteria = msg.payload.judgeCriteria

  Object.values(judgeCriteria).forEach((criteria: any) => {
    criteria.judges
      .forEach((judge: any) => {
        let calculatedCriteriaPoints = 0
        Object.values(judge.subCriteriaPoints).forEach((subCriteria: any) => {
          const weight = subCriteria.subCriteriaWeight
          const points = subCriteria.value * parseFloat(weight) / 100

          if (resolveSubCriteriaAggregation(subCriteria) === 'max') {
            // only the highest value counts (e.g. the better of two tries)
            calculatedCriteriaPoints = Math.max(points, calculatedCriteriaPoints)
          } else {
            calculatedCriteriaPoints += points
          }

          subCriteria.calculatedPoints = points
        })
        judge.calculatedCriteriaPoints = calculatedCriteriaPoints
      })
  })

  return msg
}

// --- step 2: Node-RED function node "calculateAggregatedCriteriaPoints" ---
export function calculateAggregatedCriteriaPoints (msg: any) {
  const judgeCriteria = msg.payload.judgeCriteria

  Object.values(judgeCriteria).forEach((criteria: any) => {
    const rules = resolveCriteriaRules(criteria)
    const aggregationMethod: string = rules.aggregation
    const tolerance = rules.tolerance
    const calculatedCriteriaPoints = criteria.judges
      .map((judge: any) => judge.calculatedCriteriaPoints)
      .filter((point: any) => point !== undefined && point !== null)

    const sortedCalculatedCriteriaPoints = [...calculatedCriteriaPoints || []].sort((a: any, b: any) => a - b)
    const elements = sortedCalculatedCriteriaPoints.length

    const stats: any = {}
    stats.hint = aggregationMethod
    stats.sortedValues = sortedCalculatedCriteriaPoints
    stats.min = sortedCalculatedCriteriaPoints[0]
    stats.max = sortedCalculatedCriteriaPoints[elements - 1]
    stats.diff = Math.abs(stats.max - stats.min)
    // eslint-disable-next-line no-return-assign
    stats.avg = sortedCalculatedCriteriaPoints.reduce((memo: any, value: any) => memo += value, 0) / elements

    criteria.calculatedAggregatedCriteriaStats = stats
    criteria.calculatedAggregationMethod = aggregationMethod

    if (aggregationMethod === 'average') {
      criteria.calculatedAggregatedCriteriaPoints = stats.avg
    } else if (aggregationMethod === 'bandwidth') {
      if (elements < 3) {
        if (stats.diff > tolerance) {
          stats.hint = 'error'
          stats.error = `points bandwidth is too high: ${JSON.stringify(stats.sortedValues)}, diff: ${stats.diff}`
          criteria.calculatedAggregatedCriteriaPoints = null
        } else {
          stats.hint = 'lessThan3Results'
          criteria.calculatedAggregatedCriteriaPoints = stats.avg
        }
      } else if (stats.diff === 0) {
        stats.hint = 'allEqual'
        criteria.calculatedAggregatedCriteriaPoints = stats.avg
      } else if (sortedCalculatedCriteriaPoints[0] === sortedCalculatedCriteriaPoints[1]) {
        stats.hint = '2Equal'
        criteria.calculatedAggregatedCriteriaPoints = sortedCalculatedCriteriaPoints[0]
      } else if (sortedCalculatedCriteriaPoints[0] === sortedCalculatedCriteriaPoints[2]) {
        stats.hint = '2Equal'
        criteria.calculatedAggregatedCriteriaPoints = sortedCalculatedCriteriaPoints[0]
      } else if (sortedCalculatedCriteriaPoints[1] === sortedCalculatedCriteriaPoints[2]) {
        stats.hint = '2Equal'
        criteria.calculatedAggregatedCriteriaPoints = sortedCalculatedCriteriaPoints[1]
      } else {
        const d1 = Math.abs(sortedCalculatedCriteriaPoints[0] - sortedCalculatedCriteriaPoints[1])
        const d2 = Math.abs(sortedCalculatedCriteriaPoints[1] - sortedCalculatedCriteriaPoints[2])
        if (d1 <= tolerance && d2 <= tolerance) {
          stats.hint = 'withinBandwidth'
          criteria.calculatedAggregatedCriteriaPoints = stats.avg
        } else if (d1 > tolerance && d2 > tolerance) {
          stats.hint = 'error'
          stats.error = `points bandwidth is too high: ${JSON.stringify(stats.sortedValues)}, d1: ${d1}, d2: ${d2}`
          criteria.calculatedAggregatedCriteriaPoints = null
        } else if (d1 > tolerance) {
          stats.hint = 'd1>5'
          criteria.calculatedAggregatedCriteriaPoints = (sortedCalculatedCriteriaPoints[1] + sortedCalculatedCriteriaPoints[2]) / 2
        } else if (d2 > tolerance) {
          stats.hint = 'd2>5'
          criteria.calculatedAggregatedCriteriaPoints = (sortedCalculatedCriteriaPoints[0] + sortedCalculatedCriteriaPoints[1]) / 2
        } else {
          stats.hint = 'error'
          stats.error = `unknown case for values: ${JSON.stringify(stats.sortedValues)}`
          criteria.calculatedAggregatedCriteriaPoints = null
        }
      }
    } else {
      stats.hint = 'error'
      stats.error = `aggregationMethod: ${aggregationMethod} unknown`
      criteria.calculatedAggregatedCriteriaPoints = null
    }

    criteria.calculatedAggregatedCriteriaPointsRaw = criteria.calculatedAggregatedCriteriaPoints
    // no result (null, the judges are too far apart) counts as 0 in both roundings
    criteria.calculatedAggregatedCriteriaPoints = rules.rounding === 'ceil'
      ? Math.ceil(criteria.calculatedAggregatedCriteriaPoints)
      : Number((criteria.calculatedAggregatedCriteriaPoints ?? 0).toFixed(1))
  })

  return msg
}

// --- step 3: Node-RED function node "calculateCategoryPoints" ---
export function calculateCategoryPoints (msg: any) {
  const category = msg.payload
  const stats: any = {}

  category.calculatedCategoryPoints = Object.values(category.judgeCriteria).reduce((memo: any, criteria: any) => {
    const weight = criteria.criteriaWeight
    const points = (criteria.calculatedAggregatedCriteriaPoints || 0) * weight / 100
    stats[criteria.criteriaName] = points
    return memo + points
  }, 0)
  category.calculatedCategoryPoints = Number(category.calculatedCategoryPoints.toFixed(1))

  category.calculatedCategoryStats = stats

  return msg
}

export interface EngineResponse {
  status: 200 | 400
  body: any
}

// Equivalent of POST /api/engine/calculations/points on the Node-RED engine:
// http in -> set-request-target -> link call "common" (the three nodes above) -> set-response -> http response.
export function runCalculationEngine (input: unknown): EngineResponse {
  // http in: the body arrives JSON-serialised; msg.payload and msg.req.body are the same object
  const body = JSON.parse(JSON.stringify(input ?? {}))
  const msg: any = { payload: body, req: { body } }
  // change node "set-request-target"
  msg.request = msg.payload
  msg.target = 'common'
  try {
    calculateSubCriteriaPoints(msg)
    calculateAggregatedCriteriaPoints(msg)
    calculateCategoryPoints(msg)
  } catch (error) {
    // Node-RED: the error inside the linked flow was not caught there, the link call timed out (after 3 s)
    // and the REST flow answered 400 with { error, meta, inputs }. Same status and shape, without the wait.
    const message = error instanceof Error ? error.message : String(error)
    return {
      status: 400,
      body: JSON.parse(JSON.stringify({
        error: { message },
        meta: { time: Date.now(), target: msg.target },
        inputs: msg.req.body
      }))
    }
  }
  // function node "set-response" (env.version was never set, so it is undefined and dropped by JSON)
  msg.payload = {
    meta: {
      version: undefined,
      timestamp: Date.now(),
      target: msg.target
    },
    ...msg.payload
  }
  // http response: JSON-serialised
  return { status: 200, body: JSON.parse(JSON.stringify(msg.payload)) }
}
