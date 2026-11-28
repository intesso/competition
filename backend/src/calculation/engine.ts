/* eslint-disable @typescript-eslint/no-explicit-any */
// Calculation engine (in-process). Replaces the Node-RED flow `backend/engine/flows_competition.json`.
//
// The three calculation steps below are the function bodies of the Node-RED function nodes, unchanged
// (only indentation, semicolons and the `: any` annotations TypeScript needs differ).
// test/golden-master/engine.test.ts checks this against answers recorded from the running Node-RED engine.
//
// Request/response handling mirrors the Node-RED HTTP endpoint POST /api/engine/calculations/points:
// the input is JSON-serialised like the HTTP request, the result like the HTTP response
// (so e.g. NaN becomes null and undefined properties disappear, exactly as before).

// --- Node-RED function node "calculate(Sub)CriteriaPoints" ---
export function calculateSubCriteriaPoints (msg: any) {
  const judgeCriteria = msg.payload.judgeCriteria

  Object.values(judgeCriteria).forEach((criteria: any) => {
    criteria.judges
      .forEach((judge: any) => {
        let calculatedCriteriaPoints = 0
        Object.values(judge.subCriteriaPoints).forEach((subCriteria: any) => {
          const weight = subCriteria.subCriteriaWeight
          const points = subCriteria.value * parseFloat(weight) / 100

          const name = subCriteria.subCriteriaName
          if (name.startsWith('count') && name.endsWith('Try')) {
            // special case for singleTripleUnder: only take the highest value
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

// --- Node-RED function node "calculateAggregatedCriteriaPoints" ---
export function calculateAggregatedCriteriaPoints (msg: any) {
  const judgeCriteria = msg.payload.judgeCriteria

  Object.values(judgeCriteria).forEach((criteria: any) => {
    const isSpeedDiscipline = criteria.criteriaName === 'speed' || criteria.criteriaName === 'tripleUnders'
    const aggregationMethod = isSpeedDiscipline ? 'bandwidth' : 'average'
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
        if (stats.diff > 5) {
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
        if (d1 <= 5 && d2 <= 5) {
          stats.hint = 'withinBandwidth'
          criteria.calculatedAggregatedCriteriaPoints = stats.avg
        } else if (d1 > 5 && d2 > 5) {
          stats.hint = 'error'
          stats.error = `points bandwidth is too high: ${JSON.stringify(stats.sortedValues)}, d1: ${d1}, d2: ${d2}`
          criteria.calculatedAggregatedCriteriaPoints = null
        } else if (d1 > 5) {
          stats.hint = 'd1>5'
          criteria.calculatedAggregatedCriteriaPoints = (sortedCalculatedCriteriaPoints[1] + sortedCalculatedCriteriaPoints[2]) / 2
        } else if (d2 > 5) {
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
    criteria.calculatedAggregatedCriteriaPoints = isSpeedDiscipline ? Math.ceil(criteria.calculatedAggregatedCriteriaPoints) : Number(criteria.calculatedAggregatedCriteriaPoints.toFixed(1))
  })

  return msg
}

// --- Node-RED function node "calculateCategoryPoints" ---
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
    // Node-RED: the error inside the linked flow was not caught there, the link call timed out (after 30 s)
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
