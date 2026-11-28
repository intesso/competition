// Speed calculation, copied verbatim from the Node-RED flow (backend/engine/flows_competition.json):
//   1. "calculate(Sub)CriteriaPoints"      -> per judge: count * 100/100 + falseStart * -500/100
//   2. "calculateAggregatedCriteriaPoints" -> bandwidth rule (tolerance 5), Math.ceil for speed
// Only wrapped into functions; the rule itself is unchanged.

export const SPEED_SUBCRITERIA = {
  count: { subCriteriaName: 'count', subCriteriaWeight: '100' },
  falseStart: { subCriteriaName: 'falseStart', subCriteriaWeight: '-500' }
}

// --- node 1: calculate(Sub)CriteriaPoints (unchanged body) ---
export function calculateSubCriteriaPoints (msg) {
  const judgeCriteria = msg.payload.judgeCriteria

  Object.values(judgeCriteria).forEach(criteria => {
    criteria.judges
      .forEach((judge) => {
        let calculatedCriteriaPoints = 0
        Object.values(judge.subCriteriaPoints).forEach((subCriteria) => {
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

// --- node 2: calculateAggregatedCriteriaPoints (unchanged body) ---
export function calculateAggregatedCriteriaPoints (msg) {
  const judgeCriteria = msg.payload.judgeCriteria

  Object.values(judgeCriteria).forEach(criteria => {
    const isSpeedDiscipline = criteria.criteriaName === 'speed' || criteria.criteriaName === 'tripleUnders'
    const aggregationMethod = isSpeedDiscipline ? 'bandwidth' : 'average'
    const calculatedCriteriaPoints = criteria.judges
      .map(judge => judge.calculatedCriteriaPoints)
      .filter(point => point !== undefined && point !== null)

    const sortedCalculatedCriteriaPoints = [...calculatedCriteriaPoints || []].sort((a, b) => a - b)
    const elements = sortedCalculatedCriteriaPoints.length

    const stats = {}
    stats.hint = aggregationMethod
    stats.sortedValues = sortedCalculatedCriteriaPoints
    stats.min = sortedCalculatedCriteriaPoints[0]
    stats.max = sortedCalculatedCriteriaPoints[elements - 1]
    stats.diff = Math.abs(stats.max - stats.min)
    stats.avg = sortedCalculatedCriteriaPoints.reduce((memo, value) => memo += value, 0) / elements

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

// --- live helper: run the two nodes on the current counts of one station ---
// judges: [{ judge: 1, count, fs }]
export function speedScore (judges) {
  const msg = {
    payload: {
      judgeCriteria: {
        speed: {
          criteriaName: 'speed',
          criteriaWeight: 100,
          judges: judges.map(j => ({
            judgeId: String(j.judge),
            subCriteriaPoints: {
              count: { ...SPEED_SUBCRITERIA.count, value: j.count },
              falseStart: { ...SPEED_SUBCRITERIA.falseStart, value: j.fs }
            }
          }))
        }
      }
    }
  }
  calculateSubCriteriaPoints(msg)
  calculateAggregatedCriteriaPoints(msg)
  const c = msg.payload.judgeCriteria.speed
  return {
    score: c.calculatedAggregatedCriteriaPoints,
    raw: c.calculatedAggregatedCriteriaPointsRaw,
    stats: c.calculatedAggregatedCriteriaStats,
    judgePoints: c.judges.map(j => ({ judge: Number(j.judgeId), points: j.calculatedCriteriaPoints }))
  }
}

// Which judges were used for the result (for the visualisation)
export function usedJudges (result) {
  const pts = result.judgePoints.slice().sort((a, b) => a.points - b.points)
  const h = result.stats.hint
  if (h === 'd1>5') return new Set([pts[1].judge, pts[2].judge])
  if (h === 'd2>5') return new Set([pts[0].judge, pts[1].judge])
  if (h === '2Equal') {
    const v = result.raw
    return new Set(pts.filter(p => p.points === v).map(p => p.judge))
  }
  if (h === 'error') return new Set()
  return new Set(pts.map(p => p.judge))
}

export const HINT_TEXT = {
  allEqual: 'Alle Zählungen gleich',
  '2Equal': 'Zwei Zählungen gleich',
  withinBandwidth: 'Alle innerhalb ±5 → Durchschnitt',
  'd1>5': 'Tiefster Wert > 5 daneben → verworfen',
  'd2>5': 'Höchster Wert > 5 daneben → verworfen',
  lessThan3Results: 'Weniger als 3 Zählungen',
  error: 'Abweichung > 5 – Kontrolle nötig'
}
