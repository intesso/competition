import { FunctionComponent, useContext, useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { ApiContext } from '../../contexts/ApiContext'
import { LiveDisplayTile, LiveDisplayView, LiveRun, LiveScreen } from '../../contexts/ApiContextInterface'
import { RecordCelebration } from '../../components/RecordCelebration'
import { getCategoryTitle } from '../../lib/reportUtils'
import Logo from '../../themes/default/assets/ropeskipping_swiss_logo.png'

// Public live display for a beamer (e.g. a Raspberry Pi with a browser in kiosk mode):
//   /display/<key>   the fields set up for this display under /admin/live-displays
//   /display         all fields of the current slot
// It follows the tournament queue by itself. Which screen a performance gets is set up per judging rule
// (/admin/live-displays); the server sends the screen with every tile and only the data that screen may show.
// Nothing about single judges is shown (or received).
// When the run of a slot is started with its sound track (tournament queue dashboard), the display shows the
// remaining time, and a new record played there is celebrated here.

const RETRY_MS = 5000
// a run counts as "in progress" while new jumps arrived within this many time buckets
const ACTIVE_BUCKETS = 2.5

// grid columns by number of tiles: 4 -> 2x2, 8 -> 4x2
const COLUMNS: { [tiles: number]: number } = { 1: 1, 2: 2, 3: 3, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4 }

export function LiveDisplay () {
  const { displayKey = 'all' } = useParams()
  const [searchParams] = useSearchParams()
  const tournamentName = searchParams.get('tournamentName')
  const { serverBaseUrl, getCurrentTournamentName, getTournamentByName } = useContext(ApiContext)
  const [tournamentId, setTournamentId] = useState('')
  const [view, setView] = useState(null as LiveDisplayView | null)
  const [connected, setConnected] = useState(false)
  // how far the clock of the server is ahead of the clock of this device (ms)
  const serverOffset = useRef(0)
  // redraw regularly: "in progress" ends without a new message
  const [, setTick] = useState(0)
  // when the tempo curve of a performance last grew (time of this device)
  const lastJump = useRef({} as { [performanceId: string]: { total: number, at: number } })

  // the display starts by itself, also before the server is up: keep trying
  useEffect(() => {
    let stopped = false
    let timer: number | undefined
    const resolve = async () => {
      try {
        const name = tournamentName || (await getCurrentTournamentName()).tournamentName
        const tournament = name ? await getTournamentByName(name) : null
        if (stopped) return
        if (tournament?.id) {
          setTournamentId(tournament.id)
          return
        }
      } catch (err) {
        console.error(err)
      }
      if (!stopped) timer = window.setTimeout(resolve, RETRY_MS)
    }
    resolve()
    return () => {
      stopped = true
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [tournamentName])

  useEffect(() => {
    if (!tournamentId) return
    // EventSource reconnects by itself
    const events = new EventSource(`${serverBaseUrl}/api/live/${tournamentId}/displays/${encodeURIComponent(displayKey)}/events`)
    events.onopen = () => setConnected(true)
    events.onerror = () => setConnected(false)
    events.onmessage = (event) => {
      try {
        const next = JSON.parse(event.data) as LiveDisplayView
        const now = Date.now()
        if (next.serverTime) serverOffset.current = next.serverTime - now
        for (const tile of next.tiles) {
          const total = tile.pace.reduce((sum, jumps) => sum + jumps, 0)
          const known = lastJump.current[tile.performanceId]
          if (!known || known.total !== total) {
            // the first message after opening the page says nothing about when the jumps happened
            lastJump.current[tile.performanceId] = { total, at: known ? now : 0 }
          }
        }
        setView(next)
      } catch (err) {
        console.error(err)
      }
    }
    return () => events.close()
  }, [tournamentId, displayKey])

  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 250)
    return () => window.clearInterval(timer)
  }, [])

  const tiles = view?.tiles || []
  const bucketSeconds = view?.paceBucketSeconds || 2
  const columns = COLUMNS[tiles.length] || 4
  const rows = Math.ceil(tiles.length / columns)
  // one scale for all tempo curves of the display, so the fields can be compared
  const paceMax = Math.max(1, ...tiles.flatMap((tile) => tile.pace))
  const paceLength = Math.max(0, ...tiles.map((tile) => tile.pace.length))
  const titles = [...new Set(tiles.map((tile) => getCategoryTitle(tile.categoryName)))]

  function isActive (tile: LiveDisplayTile) {
    const last = lastJump.current[tile.performanceId]
    return tile.status === 'live' && !!last && Date.now() - last.at < ACTIVE_BUCKETS * bucketSeconds * 1000
  }
  const serverNow = Date.now() + serverOffset.current
  const clock = view?.run ? getClock(view.run, serverNow) : null
  // While anybody is jumping, the newest time bucket is still filling up for all (the curves are aligned in time).
  // A run started with its track says exactly when that is.
  const running = clock ? clock.phase === 'running' : tiles.some(isActive)
  const celebration = view?.celebration && view.celebration.until > serverNow ? view.celebration : null

  return (
    <div className="live-display">
      <style>{css}</style>
      {tiles.length > 0 && (
        <header className="top">
          <div className="title">{titles.join(' · ')}</div>
          {clock && (
            <div className={`clock ${clock.phase}`} role="timer" aria-label={clock.label}>
              {clock.section && <span className="section">{clock.section}</span>}
              <span className="time">{clock.text}</span>
            </div>
          )}
          <div className="slot">Slot {view?.slotNumber}</div>
        </header>
      )}
      {tiles.length > 0 && clock && (
        <div className="progress" aria-hidden="true">
          <div className="done" style={{ width: `${clock.progress * 100}%` }} />
          {clock.marks.map((mark) => (
            <span key={mark} className="mark" style={{ left: `${mark * 100}%` }} />
          ))}
        </div>
      )}
      {tiles.length > 0
        ? (
        <main className="grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
          {tiles.map((tile) => {
            const Tile = SCREENS[tile.screen] || InfoTile
            return (
              <Tile
                key={tile.performanceId}
                tile={tile}
                active={isActive(tile)}
                running={running}
                bucketSeconds={bucketSeconds}
                paceMax={paceMax}
                paceLength={paceLength}
              />
            )
          })}
        </main>
          )
        : (
        <main className="idle">
          <img src={Logo} alt="Rope Skipping Swiss" />
        </main>
          )}
      {!connected && <div className="offline">keine Verbindung</div>}
      {celebration && <RecordCelebration celebration={celebration} />}
    </div>
  )
}

function Who ({ tile }: { tile: LiveDisplayTile }) {
  return (
    <div className="who">
      <span className="field">{tile.locationName}</span>
      <div className="names">
        <div className="name">{tile.performerName}</div>
        <div className="club">{tile.clubName}</div>
      </div>
    </div>
  )
}

// what every screen gets; a screen uses what it needs
interface TileProps {
  tile: LiveDisplayTile
  // this skipper is jumping right now
  active: boolean
  // somebody of the slot is jumping right now
  running: boolean
  bucketSeconds: number
  paceMax: number
  paceLength: number
}

// Screen "speed": combined score live, tempo and comparison with the best of the slot.
function SpeedTile ({ tile, active, running, bucketSeconds, paceMax, paceLength }: TileProps) {
  const leader = tile.rank === 1
  const tempo = getTempo(tile.pace, bucketSeconds, active)
  const status = { waiting: 'bereit', live: 'live', result: 'Resultat', review: 'wird geprüft' }[tile.status]
  // During the run the newest time bucket is still filling up: drawing it would look like slowing down.
  // Only complete buckets are drawn, the newest of them stands out.
  const drawn = running ? tile.pace.length - 1 : tile.pace.length
  const current = running ? drawn - 1 : -1
  // the curve starts at the left and grows; short runs (30 s) fill the width
  const slots = Math.max(paceLength, 15)

  return (
    <article className={`tile speed${leader ? ' leader' : ''}`}>
      <div className="head">
        <Who tile={tile} />
        {tile.rank !== null && <div className="rank">{tile.rank}.</div>}
      </div>

      <div className="main">
        <div className="score">{tile.status === 'review' ? '–' : tile.score ?? ''}</div>
        <div className="side">
          {tempo !== null && (
            <>
              <div className="tempo">{tempo.toFixed(1).replace('.', ',')}</div>
              <div className="caption">{active ? 'Sprünge pro Sekunde' : 'Sprünge pro Sekunde (Ø)'}</div>
            </>
          )}
          <div className="status">
            {tile.status === 'live' && <span className="dot" aria-hidden="true" />}
            {status}
          </div>
        </div>
      </div>

      <div className="bar" role="img" aria-label={`${Math.round(tile.share * 100)} % des besten Scores`}>
        <div className="fill" style={{ width: `${tile.share * 100}%` }} />
      </div>

      <div className="pace" role="img" aria-label="Tempo im Verlauf">
        {Array.from({ length: slots }, (_, i) => (
          <span key={i} className="col">
            {i < drawn && (
              <span className={i === current ? 'now' : ''} style={{ height: `${Math.max(tile.pace[i] > 0 ? 6 : 0, (tile.pace[i] / paceMax) * 100)}%` }} />
            )}
          </span>
        ))}
      </div>
      <div className="caption paceCaption">Tempo im Verlauf</div>
    </article>
  )
}

// Screen "total": who is on the field; the total score appears when every judge has submitted.
function TotalTile ({ tile }: TileProps) {
  const done = tile.status === 'result' && tile.score !== null
  return (
    <article className="tile info total">
      <div className="head">
        <Who tile={tile} />
      </div>
      <div className="totalScore">
        {done
          ? (
          <>
            <div className="score">{formatScore(tile.score as number)}</div>
            <div className="caption">Punkte</div>
          </>
            )
          : (
          <div className="status">{tile.status === 'live' ? 'Wertung läuft' : 'bereit'}</div>
            )}
      </div>
    </article>
  )
}

// Screen "info": who is on the field, no points.
function InfoTile ({ tile }: TileProps) {
  return (
    <article className="tile info">
      <div className="head">
        <Who tile={tile} />
      </div>
    </article>
  )
}

// The screen register: one tile component per screen of backend/src/live/screens.ts.
// "none" never arrives here (the server leaves those performances out).
const SCREENS: Partial<Record<LiveScreen, FunctionComponent<TileProps>>> = {
  speed: SpeedTile,
  total: TotalTile,
  info: InfoTile
}

// The clock of a run that was started with its sound track: countdown to the start beep, then the remaining
// time; for relays also who is jumping (the sections of the track).
function getClock (run: LiveRun, now: number) {
  const seconds = (ms: number) => {
    const s = Math.max(0, Math.ceil(ms / 1000))
    return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s)
  }
  const duration = run.endAt === null ? null : run.endAt - run.startAt
  const sections = duration !== null && run.sectionSeconds ? Math.round(duration / (run.sectionSeconds * 1000)) : 1
  const marks = Array.from({ length: Math.max(0, sections - 1) }, (_, i) => (i + 1) / sections)
  if (now < run.startAt) {
    return { phase: 'ready', text: seconds(run.startAt - now), label: 'Start in Sekunden', section: 'Start in', progress: 0, marks }
  }
  if (run.endAt === null || duration === null) {
    // no fixed time: the time since the start
    const s = Math.floor((now - run.startAt) / 1000)
    return { phase: 'running', text: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, label: 'Zeit seit dem Start', section: '', progress: 0, marks: [] }
  }
  if (now >= run.endAt) {
    return { phase: 'over', text: '0', label: 'Zeit abgelaufen', section: '', progress: 1, marks }
  }
  const elapsed = now - run.startAt
  const section = sections > 1 && run.sectionSeconds ? `Skipper ${Math.min(sections, Math.floor(elapsed / (run.sectionSeconds * 1000)) + 1)} von ${sections}` : ''
  return { phase: 'running', text: seconds(run.endAt - now), label: 'verbleibende Zeit', section, progress: elapsed / duration, marks }
}

// points as the rankings show them: whole numbers as they are, otherwise one decimal with a comma
function formatScore (score: number) {
  return Number.isInteger(score) ? String(score) : score.toFixed(1).replace('.', ',')
}

// Jumps per second: during the run from the last two complete time buckets, afterwards the average of the run.
function getTempo (pace: number[], bucketSeconds: number, active: boolean): number | null {
  const first = pace.findIndex((jumps) => jumps > 0)
  if (first < 0) return null
  if (active && pace.length >= 3) {
    return (pace[pace.length - 2] + pace[pace.length - 3]) / (2 * bucketSeconds)
  }
  let last = pace.length - 1
  while (last > first && pace[last] === 0) last--
  const total = pace.reduce((sum, jumps) => sum + jumps, 0)
  return total / ((last - first + 1) * bucketSeconds)
}

// Colors: dark surface, text in ink only; the leader's bar in the accent, everything else recedes.
const css = `
.live-display {
  --plane: #0d0d0d; --surface: #1a1a19; --ink: #f0efec; --ink-2: #c3c2b7; --muted: #898781;
  --hairline: #2c2c2a; --accent: #3987e5; --recede: #6b6a65;
  position: fixed; inset: 0; display: flex; flex-direction: column; background: var(--plane); color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  cursor: none; user-select: none; overflow: hidden;
}
.live-display .top { display: flex; justify-content: space-between; align-items: baseline; gap: 2vw; padding: 1.4vh 1.6vw 0.4vh; }
.live-display .title { flex: 1; min-width: 0; font-size: 3.2vh; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.live-display .slot { font-size: 2.4vh; color: var(--muted); white-space: nowrap; }
.live-display .clock { flex: none; display: flex; align-items: baseline; gap: 1.2vw; white-space: nowrap; font-variant-numeric: tabular-nums; }
.live-display .clock .section { font-size: 2.6vh; color: var(--ink-2); }
.live-display .clock .time { font-size: 4.4vh; font-weight: 700; line-height: 1; min-width: 2ch; text-align: right; }
.live-display .clock.over .time { color: var(--muted); }
.live-display .progress { position: relative; flex: none; height: 0.8vh; margin: 0.6vh 1.2vh 0; background: var(--hairline); border-radius: 0.4vh; overflow: hidden; }
.live-display .progress .done { height: 100%; background: var(--ink-2); transition: width 0.25s linear; }
.live-display .progress .mark { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--plane); }
.live-display .grid { flex: 1; min-height: 0; display: grid; gap: 1.2vh; padding: 1.2vh; }
.live-display .idle { flex: 1; display: grid; place-items: center; }
.live-display .idle img { width: 28vmin; opacity: 0.55; }
.live-display .offline { position: absolute; right: 1vw; bottom: 1vh; font-size: 1.8vh; color: var(--muted); }

.live-display .tile {
  container-type: size; min-width: 0; min-height: 0; background: var(--surface); border-radius: 1.6vh;
  border: 2px solid transparent; display: flex; flex-direction: column; gap: 1.4vh; padding: 2vh 1.4vw; overflow: hidden;
}
.live-display .tile.leader { border-color: var(--accent); }
.live-display .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 2cqw; min-width: 0; }
.live-display .who { display: flex; align-items: flex-start; gap: 2.5cqw; min-width: 0; }
.live-display .field {
  flex: none; font-size: min(7cqh, 5.4cqw); font-weight: 600; color: var(--ink-2);
  border: 1px solid var(--muted); border-radius: 0.8cqh; padding: 0.2cqh 1.4cqw; line-height: 1.25;
}
.live-display .names { min-width: 0; }
.live-display .name { font-size: min(8cqh, 6cqw); font-weight: 700; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.live-display .club { font-size: min(5cqh, 3.8cqw); color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 0.6cqh; }
.live-display .rank { flex: none; font-size: min(11cqh, 8cqw); font-weight: 700; line-height: 1; color: var(--ink-2); }
.live-display .leader .rank { color: var(--ink); }

.live-display .main { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: space-between; gap: 3cqw; }
.live-display .score { font-size: min(38cqh, 30cqw); font-weight: 700; line-height: 0.9; letter-spacing: -0.02em; }
.live-display .side { text-align: right; min-width: 0; }
.live-display .tempo { font-size: min(13cqh, 10cqw); font-weight: 600; line-height: 1; }
.live-display .caption { font-size: min(4.6cqh, 3.5cqw); color: var(--muted); margin-top: 0.5cqh; }
.live-display .status { font-size: min(5.4cqh, 4.2cqw); color: var(--ink-2); margin-top: 2cqh; display: flex; align-items: center; justify-content: flex-end; gap: 1cqw; }
.live-display .dot { width: 1.6cqh; height: 1.6cqh; border-radius: 50%; background: var(--accent); }

.live-display .bar { flex: none; height: min(3.4cqh, 24px); background: var(--hairline); border-radius: 4px; overflow: hidden; }
.live-display .fill { height: 100%; background: var(--muted); border-radius: 0 4px 4px 0; transition: width 0.3s linear; }
.live-display .leader .fill { background: var(--accent); }

.live-display .pace { flex: none; height: 19cqh; display: flex; align-items: flex-end; gap: 2px; border-bottom: 1px solid var(--hairline); }
.live-display .col { flex: 1; min-width: 0; height: 100%; display: flex; align-items: flex-end; }
.live-display .col > span { width: 100%; background: var(--recede); border-radius: 4px 4px 0 0; }
.live-display .col > span.now { background: var(--accent); }
.live-display .paceCaption { margin-top: -0.6vh; }

.live-display .tile.info { justify-content: center; }
.live-display .tile.total { justify-content: space-between; }
.live-display .totalScore { display: flex; align-items: baseline; gap: 2cqw; }
.live-display .totalScore .score { font-size: min(40cqh, 26cqw); }
.live-display .totalScore .caption { font-size: min(6cqh, 4cqw); }
.live-display .totalScore .status { font-size: min(8cqh, 5cqw); justify-content: flex-start; margin-top: 0; }
.live-display .tile.info .name { font-size: min(14cqh, 8cqw); white-space: normal; }
.live-display .tile.info .club { font-size: min(8cqh, 5cqw); }
.live-display .tile.info .field { font-size: min(9cqh, 6cqw); }
`
