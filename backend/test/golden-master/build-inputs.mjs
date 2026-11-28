// Builds calculation messages (the payload the backend sends to the calculation engine),
// shaped exactly like JudgingRuleService.prepareCalculationMessage().
//
//   node test/golden-master/build-inputs.mjs <source> > inputs.json
//   source: postman | synthetic | backup
//
// postman   : raw points from the committed postman test collections, replayed per performance
// synthetic : random + edge-case raw points for every criteria in master-data/Criteria.csv (seeded, reproducible)
// backup    : raw point backups in ./backup (real competition data, NOT committed), replayed in time order

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const backend = path.resolve(here, '../..')

// ---------- master data ----------
function parseCsv (text) {
  const rows = []; let row = []; let cell = ''; let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(r => r.length > 1)
}

function parseInput (valueType, input) {
  if (valueType === 'integer' || valueType === 'int') return parseInt(input)
  if (valueType === 'number' || valueType === 'float') return parseFloat(input)
  return input
}

// same grouping as 0002-insert-master-data.ts
export function loadCriteria () {
  const rows = parseCsv(fs.readFileSync(path.join(backend, 'src/lib/db-migrations/master-data/Criteria.csv'), 'utf8'))
  rows.shift()
  const grouped = {}
  for (const row of rows) (grouped[`${row[0]}-${row[1]}`] ||= []).push(row)
  return Object.values(grouped).map(rs => ({
    id: rs[0][0],
    judgingRuleId: rs[0][1],
    judgingRuleName: rs[0][2],
    criteriaName: rs[0][3],
    criteriaWeight: parseFloat(rs[0][5]),
    subCriteriaDefinition: rs.reduce((memo, row) => {
      memo[row[6]] = {
        subCriteriaName: row[6],
        subCriteriaDescription: row[7],
        subCriteriaWeight: parseFloat(row[8]),
        valueType: row[9],
        rangeStart: parseInput(row[9], row[10]),
        rangeEnd: parseInput(row[9], row[11]),
        step: parseInt(row[12]),
        uiPosition: row[14]
      }
      return memo
    }, {})
  }))
}

const criteriaList = loadCriteria()
const criteriaById = Object.fromEntries(criteriaList.map(c => [c.id, c]))

// ---------- message builder (prepareCalculationMessage) ----------
function buildMessage (rawPoints, meta) {
  const groupedCriteria = rawPoints.reduce((memo, rawPoint) => {
    const criteria = criteriaById[rawPoint.criteriaId]
    if (criteria) {
      memo[criteria.criteriaName] = memo[criteria.criteriaName] ?? {}
      memo[criteria.criteriaName].criteriaId = rawPoint.criteriaId
      memo[criteria.criteriaName].criteriaName = criteria.criteriaName
      memo[criteria.criteriaName].criteriaWeight = criteria.criteriaWeight
      memo[criteria.criteriaName].judges = memo[criteria.criteriaName].judges ?? []
      memo[criteria.criteriaName].judges.push({
        judgeId: rawPoint.judgeId || rawPoint.tournamentJudgeId,
        judgeName: rawPoint.judgeName || rawPoint.judge?.judgeName,
        subCriteriaPoints: rawPoint.subCriteriaPoints
      })
      memo[criteria.criteriaName].calculatedAggregatedCriteriaPoints = undefined
    }
    return memo
  }, {})
  return {
    tournamentId: meta.tournamentId || 'tournament',
    performanceId: meta.performanceId || 'performance',
    disqualified: false,
    performerId: 'performer',
    categoryId: 'category',
    categoryName: meta.categoryName || 'category',
    judgingRulId: meta.judgingRuleId || 'judgingRule',
    judgingRuleName: meta.judgingRuleName || 'judgingRule',
    timestamp: meta.timestamp,
    judgeCriteria: groupedCriteria,
    complete: undefined,
    calculatedTimestamp: undefined,
    calculatedCategoryPoints: 0
  }
}

// rawPoints keyed like the DB unique key (performance, judge, criteria): an update replaces the earlier value
function replay (rawPoints, meta) {
  const current = new Map()
  const messages = []
  for (const rp of rawPoints) {
    const key = `${rp.judgeId || rp.tournamentJudgeId}|${rp.criteriaId}`
    current.delete(key)
    current.set(key, rp)
    messages.push(buildMessage([...current.values()], { ...meta, timestamp: rp.timestamp }))
  }
  return messages
}

// ---------- sources ----------
function fromPostman () {
  const dir = path.join(backend, 'test')
  const files = fs.readdirSync(dir).filter(f => f.startsWith('competition-tests-') && f.endsWith('.postman_collection.json')).sort()
  const messages = []
  for (const f of files) {
    const coll = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
    const folders = []
    const walk = (items, name) => {
      const rps = []
      for (const it of items) {
        if (it.item) walk(it.item, it.name)
        else if (it.request?.method === 'POST' && String(it.request.url?.raw || it.request.url).includes('/judging/raw-points')) {
          const raw = it.request.body.raw.replace(/"\{\{(\w+)\}\}"/g, '"$1"').replace(/\{\{(\w+)\}\}/g, '0')
          rps.push(JSON.parse(raw))
        }
      }
      if (rps.length) folders.push({ name: `${f} / ${name}`, rps })
    }
    walk(coll.item, f)
    for (const { name, rps } of folders) {
      for (const m of replay(rps, { performanceId: name })) messages.push({ source: `postman: ${name}`, input: m })
    }
  }
  return messages
}

function rng (seed) {
  let s = seed >>> 0
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function fromSynthetic () {
  const rand = rng(20261128)
  const int = (a, b) => a + Math.floor(rand() * (b - a + 1))
  const pick = (arr) => arr[Math.floor(rand() * arr.length)]
  const byRule = {}
  for (const c of criteriaList) (byRule[c.judgingRuleId] ||= []).push(c)
  const messages = []

  const valueFor = (sub, base) => {
    const lo = Number(sub.rangeStart); const hi = Number(sub.rangeEnd); const step = Number(sub.step) || 1
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return int(0, 10)
    if (base !== undefined) return Math.min(hi, Math.max(lo, base))
    return lo + step * int(0, Math.floor((hi - lo) / step))
  }

  for (const [ruleId, criteria] of Object.entries(byRule)) {
    for (let n = 0; n < 250; n++) {
      const rps = []
      for (const c of criteria) {
        if (rand() < 0.1) continue // criteria not judged yet
        const judgeCount = pick([1, 2, 3, 3, 3, 3, 4, 5])
        // shared base per sub criteria so the judges are close (exercises the bandwidth cases)
        const bases = Object.fromEntries(Object.values(c.subCriteriaDefinition).map(s => [s.subCriteriaName, valueFor(s)]))
        const mode = pick(['close', 'close', 'equal', 'edge5', 'wide', 'random'])
        for (let j = 0; j < judgeCount; j++) {
          const subCriteriaPoints = {}
          for (const s of Object.values(c.subCriteriaDefinition)) {
            const b = bases[s.subCriteriaName]
            const isCount = s.subCriteriaName.startsWith('count')
            let v
            if (s.subCriteriaName === 'falseStart') v = rand() < 0.15 ? int(1, Math.max(1, Number(s.rangeEnd) || 1)) : 0
            else if (mode === 'equal') v = b
            else if (mode === 'edge5' && isCount) v = valueFor(s, b + pick([-5, 0, 5, 6, -6]))
            else if (mode === 'close') v = valueFor(s, b + int(-4, 4))
            else if (mode === 'wide') v = valueFor(s, b + int(-15, 15))
            else v = valueFor(s)
            subCriteriaPoints[s.subCriteriaName] = { ...s, value: v }
          }
          rps.push({ judgeId: `J${j + 1}`, judgeName: `Judge ${j + 1}`, criteriaId: c.id, subCriteriaPoints })
        }
      }
      if (!rps.length) continue
      messages.push({ source: `synthetic: ${criteria[0].judgingRuleName} #${n}`, input: buildMessage(rps, { judgingRuleId: ruleId, judgingRuleName: criteria[0].judgingRuleName }) })
    }
  }

  // hand-made edge cases for the speed bandwidth rule
  const speed = criteriaList.find(c => c.criteriaName === 'speed')
  const tu = criteriaList.find(c => c.criteriaName === 'tripleUnders')
  const speedCase = (counts, fs = []) => buildMessage(counts.map((count, i) => ({
    judgeId: `J${i + 1}`, judgeName: `Judge ${i + 1}`, criteriaId: speed.id,
    subCriteriaPoints: { count: { ...speed.subCriteriaDefinition.count, value: count }, falseStart: { ...speed.subCriteriaDefinition.falseStart, value: fs[i] ?? 0 } }
  })), {})
  const edge = [
    [[100]], [[100, 105]], [[100, 106]], [[100, 100, 100]], [[100, 100, 120]], [[80, 100, 100]], [[100, 120, 100]],
    [[100, 105, 110]], [[100, 106, 111]], [[100, 105, 111]], [[100, 106, 110]], [[100, 120, 140]], [[100, 101]],
    [[100, 101, 103]], [[0, 0, 0]], [[100, 100, 100], [1, 0, 0]], [[100, 100, 100], [1, 1, 1]], [[100, 105, 110, 200]],
    [[100, 100, 100, 100, 100]], [[99, 100, 101, 102]], [[100, 104, 109]], [[100, 103, 109]]
  ]
  for (const [counts, fs] of edge) messages.push({ source: `edge: speed ${JSON.stringify(counts)} fs ${JSON.stringify(fs || [])}`, input: speedCase(counts, fs) })
  // triple under: only the best try counts
  const tuCase = (tries) => buildMessage(tries.map((t, i) => ({
    judgeId: `J${i + 1}`, judgeName: `Judge ${i + 1}`, criteriaId: tu.id,
    subCriteriaPoints: Object.fromEntries(Object.values(tu.subCriteriaDefinition).map((s, k) => [s.subCriteriaName, { ...s, value: t[k] ?? 0 }]))
  })), {})
  for (const tries of [[[10, 20], [10, 20], [20, 10]], [[0, 0], [0, 0], [0, 0]], [[50, 3], [3, 52], [49, 49]], [[30, 40], [41, 1], [35, 46]]]) {
    messages.push({ source: `edge: tripleUnders ${JSON.stringify(tries)}`, input: tuCase(tries) })
  }
  // malformed values: null / missing value / string value / missing subCriteriaPoints (engine throws -> HTTP 400)
  const bad = speedCase([100, 100, 100])
  bad.judgeCriteria.speed.judges[0].subCriteriaPoints.count.value = null
  messages.push({ source: 'edge: value null', input: bad })
  const missing = speedCase([100, 101, 102])
  delete missing.judgeCriteria.speed.judges[1].subCriteriaPoints.count.value
  messages.push({ source: 'edge: value missing', input: missing })
  const str = speedCase([100, 101, 102])
  str.judgeCriteria.speed.judges[2].subCriteriaPoints.count.value = '102'
  messages.push({ source: 'edge: value string', input: str })
  const thrown = speedCase([100, 101, 102])
  delete thrown.judgeCriteria.speed.judges[0].subCriteriaPoints
  messages.push({ source: 'edge: no subCriteriaPoints (throws)', input: thrown })
  messages.push({ source: 'edge: empty judgeCriteria', input: buildMessage([], {}) })
  return messages
}

function fromBackup () {
  const dir = path.join(backend, 'backup')
  if (!fs.existsSync(dir)) return []
  const all = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()
    .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
  const byPerf = {}
  for (const rp of all) (byPerf[`${rp.tournamentName}|${rp.performanceName}`] ||= []).push(rp)
  const messages = []
  for (const [key, rps] of Object.entries(byPerf)) {
    for (const m of replay(rps, { performanceId: key })) messages.push({ source: `backup: ${key}`, input: m })
  }
  return messages
}

const source = process.argv[2]
const out = { postman: fromPostman, synthetic: fromSynthetic, backup: fromBackup }[source]
if (!out) { console.error('usage: build-inputs.mjs postman|synthetic|backup'); process.exit(1) }
process.stdout.write(JSON.stringify(out()))
