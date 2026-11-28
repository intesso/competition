// Shared client helpers: live state via SSE and clock sync with the server.

export const clock = { offset: 0, rtt: Infinity }

export function serverNow () { return Date.now() + clock.offset }

export async function syncClock (samples = 6) {
  let best = { rtt: Infinity, offset: 0 }
  for (let i = 0; i < samples; i++) {
    const t0 = Date.now()
    try {
      const { now } = await (await fetch('/time', { cache: 'no-store' })).json()
      const t1 = Date.now()
      const rtt = t1 - t0
      if (rtt < best.rtt) best = { rtt, offset: now - (t0 + t1) / 2 }
    } catch { /* retry next round */ }
  }
  if (best.rtt < Infinity) Object.assign(clock, best)
  return clock
}

export function connect (onState, onStatus = () => {}) {
  let es
  function open () {
    es = new EventSource('/events')
    es.onopen = () => onStatus(true)
    es.onerror = () => onStatus(false)
    es.onmessage = (e) => onState(JSON.parse(e.data))
  }
  open()
  syncClock()
  setInterval(syncClock, 20000)
  return () => es.close()
}

export function post (url, body) {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).then(r => r.json())
}

export function fmtTime (ms) {
  if (ms < 0) ms = 0
  const s = Math.ceil(ms / 1000)
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s)
}

export function el (tag, attrs = {}, ...children) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (v !== false && v != null) e.setAttribute(k, v)
  }
  for (const c of children.flat()) if (c != null) e.append(c)
  return e
}

export const JUDGE_COLORS = ['#4cc2ff', '#ffb547', '#d59bff']
