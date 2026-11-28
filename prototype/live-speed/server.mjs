// Live-Speed prototype server (no dependencies).
// Serves the counter / control / display pages, pushes state via Server-Sent Events,
// streams the official competition tracks from SOUNDS_DIR (they are not copied into the repo).
//
//   node prototype/live-speed/server.mjs
//   PORT=8090 SOUNDS_DIR=/path/to/01_Wettkampfsignale node prototype/live-speed/server.mjs

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(__dirname, 'public')
const PORT = parseInt(process.env.PORT || '8090')
const SOUNDS_DIR = process.env.SOUNDS_DIR || '/Users/andineck/dev/tmp/01_Wettkampfsignale'

// Beep positions were measured from the audio files (onset of the start and end beep, seconds).
const TRACKS = {
  srss30: { label: '30 s Speed Sprint (SRSS)', file: '02_Einzelwettkampf/30sec (SRSS) Single Rope Speed Sprint.mp3', start: 9.21, end: 39.21 },
  srse60: { label: '1 min Speed Endurance', file: '02_Einzelwettkampf/1min Single Rope Speed Endurance.mp3', start: 9.865, end: 69.865 },
  srse120: { label: '2 min Speed Endurance', file: '02_Einzelwettkampf/2min Single Rope Speed Endurance.mp3', start: 10.295, end: 130.295 },
  srse180: { label: '3 min Speed Endurance (SRSE)', file: '02_Einzelwettkampf/3min (SRSE) Single Rope Speed Endurance.mp3', start: 10.265, end: 190.265 }
}

const JUDGES = 3
const END_GRACE_MS = 300 // taps arriving shortly after the end beep (network latency) still count

const state = {
  tracks: Object.fromEntries(Object.entries(TRACKS).map(([id, t]) => [id, { label: t.label, start: t.start, end: t.end }])),
  heat: {
    slotNumber: 12,
    title: 'Einzel U15 · Speed 30 s',
    trackId: 'srss30',
    stations: makeStations(8)
  },
  run: { id: 1, phase: 'idle', startAt: null, endAt: null, trackStartedAt: null },
  counts: {}, // counts[station][judge] = { count, fs, seq, confirmed, seen }
  sim: false
}
resetCounts()

function makeStations (n) {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    location: `F${i + 1}`,
    name: `Skipper ${i + 1}`,
    club: `Verein ${String.fromCharCode(65 + (i % 5))}`
  }))
}

function resetCounts () {
  const old = state.counts || {}
  state.counts = {}
  for (const s of state.heat.stations) {
    state.counts[s.id] = {}
    for (let j = 1; j <= JUDGES; j++) {
      const prev = old?.[s.id]?.[j]
      state.counts[s.id][j] = { count: 0, fs: 0, seq: 0, confirmed: false, seen: prev?.seen || 0 }
    }
  }
}

// ---------- SSE broadcast (throttled) ----------
const clients = new Set()
let pending = false
function broadcast () {
  if (pending) return
  pending = true
  setTimeout(() => {
    pending = false
    const msg = `data: ${JSON.stringify({ ...state, serverNow: Date.now() })}\n\n`
    for (const res of clients) res.write(msg)
  }, 40)
}

// ---------- phase machine ----------
setInterval(() => {
  const now = Date.now()
  const r = state.run
  if (r.phase === 'armed' && now >= r.startAt) { r.phase = 'running'; broadcast() }
  if (r.phase === 'running' && now >= r.endAt) { r.phase = 'ended'; broadcast() }
  if (state.sim) simulate(now)
}, 50)

// ---------- simulation of counters that are not connected ----------
const simModel = {}
function simulate (now) {
  const r = state.run
  if (r.phase !== 'running' && r.phase !== 'ended') return
  for (const s of state.heat.stations) {
    const m = simModel[s.id] ||= {
      rate: 2.6 + Math.random() * 1.2, // steps per second (right foot)
      judges: Array.from({ length: JUDGES }, () => ({ bias: Math.random() < 0.12 ? -(6 + Math.floor(Math.random() * 5)) : Math.round((Math.random() - 0.5) * 4), lag: Math.random() * 400 }))
    }
    const t = Math.min(now, r.endAt) - r.startAt
    for (let j = 1; j <= JUDGES; j++) {
      const c = state.counts[s.id][j]
      if (now - c.seen < 3000) continue // a real device is connected for this judge
      const jm = m.judges[j - 1]
      const tj = Math.max(0, t - jm.lag)
      const fatigue = 1 - 0.12 * (tj / ((r.endAt - r.startAt) || 1))
      let count = Math.floor((tj / 1000) * m.rate * fatigue)
      if (r.phase === 'ended') count = Math.max(0, count + jm.bias)
      else count = Math.max(0, count + Math.round(jm.bias * (tj / (r.endAt - r.startAt))))
      if (count !== c.count) {
        c.count = count
        c.seq++
        broadcast()
      }
      if (r.phase === 'ended' && !c.confirmed && now - r.endAt > 2500 + j * 700) { c.confirmed = true; broadcast() }
    }
  }
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' }

function json (res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(obj))
}

function readBody (req) {
  return new Promise((resolve) => {
    let b = ''
    req.on('data', (d) => { b += d; if (b.length > 1e5) req.destroy() })
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')) } catch { resolve({}) } })
  })
}

function serveFile (req, res, file, type) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found') }
    const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range)
    if (range) {
      const start = range[1] ? parseInt(range[1]) : 0
      const end = range[2] ? parseInt(range[2]) : st.size - 1
      res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${st.size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 })
      return fs.createReadStream(file, { start, end }).pipe(res)
    }
    res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'accept-ranges': 'bytes', 'cache-control': 'no-cache' })
    fs.createReadStream(file).pipe(res)
  })
}

async function control (body) {
  const r = state.run
  switch (body.action) {
    case 'setup': {
      const n = Math.max(1, Math.min(8, parseInt(body.stations) || state.heat.stations.length))
      const old = state.heat.stations
      state.heat.stations = makeStations(n).map((s, i) => old[i] ? { ...s, ...old[i], id: i + 1 } : s)
      if (body.trackId && TRACKS[body.trackId]) state.heat.trackId = body.trackId
      if (typeof body.title === 'string') state.heat.title = body.title
      if (body.slotNumber) state.heat.slotNumber = parseInt(body.slotNumber)
      if (Array.isArray(body.names)) body.names.forEach((nm, i) => { if (state.heat.stations[i] && nm) Object.assign(state.heat.stations[i], nm) })
      resetRun()
      break
    }
    case 'start': {
      // trackStartedAt: server time when the audio started playing on the control device.
      // Without audio (demo) the start beep is simulated 3 s from now.
      const t = TRACKS[state.heat.trackId]
      const startedAt = body.trackStartedAt || (Date.now() - t.start * 1000 + 3000)
      resetCounts()
      Object.assign(r, { id: r.id + 1, phase: 'armed', trackStartedAt: startedAt, startAt: Math.round(startedAt + t.start * 1000), endAt: Math.round(startedAt + t.end * 1000) })
      for (const k of Object.keys(simModel)) delete simModel[k]
      break
    }
    case 'stop': if (r.phase === 'armed' || r.phase === 'running') { r.phase = 'ended'; r.endAt = Date.now() } break
    case 'reset': resetRun(); break
    case 'next': state.heat.slotNumber++; resetRun(); break
    case 'sim': state.sim = !!body.on; break
  }
  broadcast()
}

function resetRun () {
  Object.assign(state.run, { id: state.run.id + 1, phase: 'idle', startAt: null, endAt: null, trackStartedAt: null })
  resetCounts()
}

function count (body) {
  const c = state.counts?.[body.station]?.[body.judge]
  if (!c) return { ok: false, error: 'unknown station/judge' }
  c.seen = Date.now()
  if (body.runId !== state.run.id) return { ok: false, error: 'stale run', runId: state.run.id }
  if (body.seq <= c.seq) return { ok: true, ignored: true }
  const r = state.run
  const now = Date.now()
  const countingOpen = r.phase === 'running' || (r.phase === 'armed' && now >= r.startAt) || (r.phase === 'ended' && now <= r.endAt + END_GRACE_MS)
  const fsOpen = r.phase === 'armed' || r.phase === 'running'
  c.seq = body.seq
  if (countingOpen && Number.isInteger(body.count) && body.count >= 0) {
    c.count = body.count
  }
  if ((fsOpen || r.phase === 'ended') && Number.isInteger(body.fs) && body.fs >= 0 && body.fs <= 4) c.fs = body.fs
  if (typeof body.confirmed === 'boolean' && r.phase === 'ended') c.confirmed = body.confirmed
  broadcast()
  return { ok: true, count: c.count, fs: c.fs }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const p = url.pathname

  if (p === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
    res.write(`retry: 1000\ndata: ${JSON.stringify({ ...state, serverNow: Date.now() })}\n\n`)
    clients.add(res)
    const ka = setInterval(() => res.write(': ka\n\n'), 15000)
    req.on('close', () => { clients.delete(res); clearInterval(ka) })
    return
  }
  if (p === '/time') return json(res, 200, { now: Date.now() })
  if (p === '/api/count' && req.method === 'POST') {
    const body = await readBody(req)
    // seen-ping without changing anything
    if (body.ping) { const c = state.counts?.[body.station]?.[body.judge]; if (c) { c.seen = Date.now(); broadcast() } return json(res, 200, { ok: true }) }
    return json(res, 200, count(body))
  }
  if (p === '/api/control' && req.method === 'POST') { await control(await readBody(req)); return json(res, 200, { ok: true }) }
  if (p === '/api/info') return json(res, 200, { addresses: lanAddresses(), port: PORT })
  if (p.startsWith('/sounds/')) {
    const t = TRACKS[p.slice(8)]
    if (!t) { res.writeHead(404); return res.end() }
    return serveFile(req, res, path.join(SOUNDS_DIR, t.file), 'audio/mpeg')
  }
  const rel = p === '/' ? '/index.html' : p
  const file = path.normalize(path.join(PUBLIC, rel))
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end() }
  serveFile(req, res, file, MIME[path.extname(file)] || 'application/octet-stream')
})

function lanAddresses () {
  return Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address)
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Live-Speed prototype on http://localhost:${PORT}`)
  for (const a of lanAddresses()) console.log(`  LAN: http://${a}:${PORT}`)
})
