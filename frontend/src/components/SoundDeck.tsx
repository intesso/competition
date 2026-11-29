import { useSnackbar } from 'notistack'
import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useInterval } from 'usehooks-ts'
import { ApiContext } from '../contexts/ApiContext'
import { LivePlayback, LiveSoundCommand, SoundItem } from '../contexts/ApiContextInterface'
import { playJingle, stopJingle } from '../lib/celebration'
import { parseError } from '../lib/common'
import { deviceId } from '../lib/deviceId'
import * as engine from '../lib/soundEngine'

export interface DeckState {
  item: SoundItem | null
  status: 'idle' | 'loading' | 'playing' | 'paused'
  durationSeconds: number | null
  fading: boolean
}

// What plays the sound of the tournament, seen from this device: the device itself, or (remote) a sound desk
// on another notebook that carries out what is asked for here.
export interface Deck {
  remote: boolean
  state: DeckState
  // where the sound is right now (seconds); read it while drawing, see useTick
  getPosition: () => number
  // 0..1, of this device (a remote deck is set at the sound desk)
  volume: number
  setVolume: (volume: number) => void
  play: (item: SoundItem) => Promise<void>
  pause: () => void
  resume: () => void
  seek: (seconds: number) => void
  // stops the sound, at once or fading out; a track with a start beep also ends the run of the slot
  stop: (fadeMs?: number) => void
  // the jingle of a new record: the sound file of the event or the built-in fanfare.
  // Returns what plays ('desk': the sound desk plays it), null: no sound
  playRecordJingle: () => Promise<'file' | 'fanfare' | 'desk' | null>
  stopRecordJingle: (fadeMs?: number) => void
}

const IDLE: DeckState = { item: null, status: 'idle', durationSeconds: null, fading: false }
const noop = () => undefined

const DeckContext = createContext<Deck>({
  remote: false,
  state: IDLE,
  getPosition: () => 0,
  volume: 1,
  setVolume: noop,
  play: async () => undefined,
  pause: noop,
  resume: noop,
  seek: noop,
  stop: noop,
  playRecordJingle: async () => null,
  stopRecordJingle: noop
})

export function useDeck () {
  return useContext(DeckContext)
}

// draws again every 250 ms while active (for positions and countdowns)
export function useTick (active: boolean) {
  const [, setTick] = useState(0)
  useInterval(() => setTick((tick) => tick + 1), active ? 250 : null)
}

// a command older than this was meant for the desks connected then
const COMMAND_MAX_AGE_MS = 4000
// how long a remote deck waits for the sound desk to start
const REMOTE_START_MS = 4000
// the record is on the displays for 15 seconds; a sound desk fades the jingle after that by itself
const RECORD_JINGLE_MS = 15000

export interface SoundDeckProviderProps {
  tournamentId: string
  // true: this device does not play, the sound desks do
  remote: boolean
  // what the server knows about the sound that is playing somewhere (pushed view)
  playback: LivePlayback | null
  // how far the clock of the server is ahead of the clock of this device (ms)
  serverOffset: number
  // changes whenever the connection to the server was opened again: tell again what plays here
  connection: number
  // sound desk only: the command of another device to carry out
  command?: LiveSoundCommand | null
  children: ReactNode
}

export function SoundDeckProvider ({ tournamentId, remote, playback, serverOffset, connection, command, children }: SoundDeckProviderProps) {
  const { getSoundUrl, startRun, stopRun, reportPlayback, sendSoundCommand, getRecordJingle } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const local = useSyncExternalStore(engine.subscribeEngine, engine.getEngineState)
  // remote: what was asked for and has not shown up in the playback yet
  const [pending, setPending] = useState(null as { item: SoundItem, until: number } | null)
  // the sound file of the event for the record jingle, null: the built-in fanfare
  const jingle = useRef(null as string | null)
  const reported = useRef(false)
  const lastCommand = useRef('')
  const recordTimer = useRef(0)

  // known before the click, so the sound starts with it
  async function loadJingle () {
    try {
      jingle.current = (await getRecordJingle()).file
    } catch (err) {
      console.error(err)
    }
  }
  useEffect(() => {
    loadJingle()
  }, [])
  useInterval(loadJingle, 30000)

  // ---------- this device plays ----------

  async function playHere (item: SoundItem) {
    await engine.play(item, getSoundUrl(item.file))
    if (!item.timed || !tournamentId) return
    // wait until the sound really runs, then tell the server where the track is
    if ((await engine.waitUntilRunning(item)) !== null) await startRun(tournamentId, engine.getPosition())
  }

  function stopHere (fadeMs = 0) {
    const item = engine.getEngineState().item
    engine.stop(item?.timed ? 0 : fadeMs)
    if (item?.timed && tournamentId) stopRun(tournamentId).catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }

  async function recordJingleHere () {
    const sound = await playJingle(jingle.current ? getSoundUrl(jingle.current) : null)
    if (sound === 'fanfare' && jingle.current) {
      enqueueSnackbar('Die Jingle-Datei konnte nicht abgespielt werden, es läuft die Standard-Fanfare.', { variant: 'warning' })
      loadJingle()
    }
    return sound
  }

  // the others see what plays here
  useEffect(() => {
    if (!tournamentId) return
    const playing = local.item && (local.status === 'playing' || local.status === 'paused')
    if (!playing && !reported.current) return
    reported.current = !!playing
    const report = playing && local.item
      ? { item: local.item, status: local.status as 'playing' | 'paused', positionSeconds: engine.getPosition(), durationSeconds: local.durationSeconds }
      : null
    reportPlayback(tournamentId, deviceId, report).catch((err) => console.error(err))
  }, [tournamentId, local, connection])

  // sound desk: carry out what another device asked for
  useEffect(() => {
    if (!command || command.id === lastCommand.current) return
    lastCommand.current = command.id
    if (Date.now() + serverOffset - command.at > COMMAND_MAX_AGE_MS) return
    if (command.action === 'play' && command.item) {
      playHere(command.item).catch((err) => enqueueSnackbar(`Ton konnte nicht abgespielt werden: ${parseError(err)}`, { variant: 'error' }))
    } else if (command.action === 'pause') engine.pause()
    else if (command.action === 'resume') engine.resume().catch((err) => console.error(err))
    else if (command.action === 'seek') engine.seek(command.positionSeconds ?? 0)
    else if (command.action === 'stop') stopHere(command.fadeMs)
    else if (command.action === 'record') {
      window.clearTimeout(recordTimer.current)
      recordJingleHere().then((sound) => {
        if (!sound) enqueueSnackbar('Der Rekord-Jingle konnte auf diesem Gerät nicht abgespielt werden.', { variant: 'warning' })
      })
      recordTimer.current = window.setTimeout(() => stopJingle(1000), RECORD_JINGLE_MS)
    } else if (command.action === 'recordStop') {
      window.clearTimeout(recordTimer.current)
      stopJingle(command.fadeMs ?? 0)
    }
  }, [command?.id])

  // ---------- a sound desk plays ----------

  async function send (action: Omit<LiveSoundCommand, 'id' | 'at'>) {
    const { desks } = await sendSoundCommand(tournamentId, action)
    if (desks === 0) throw new Error('Kein Ton-Pult verbunden.')
  }

  function sendQuietly (action: Omit<LiveSoundCommand, 'id' | 'at'>) {
    send(action).catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }

  // the sound desk has started (or not)
  useEffect(() => {
    if (pending && playback?.item.key === pending.item.key) setPending(null)
  }, [playback, pending])
  useInterval(
    () => {
      if (!pending || Date.now() < pending.until) return
      setPending(null)
      enqueueSnackbar(`Das Ton-Pult hat «${pending.item.title}» nicht gestartet.`, { variant: 'error' })
    },
    pending ? 250 : null
  )

  const deck = useMemo<Deck>(() => {
    if (!remote) {
      return {
        remote: false,
        state: local,
        getPosition: engine.getPosition,
        volume: local.volume,
        setVolume: engine.setVolume,
        play: playHere,
        pause: engine.pause,
        resume: () => {
          engine.resume().catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
        },
        seek: engine.seek,
        stop: stopHere,
        playRecordJingle: recordJingleHere,
        stopRecordJingle: stopJingle
      }
    }
    const state: DeckState = pending
      ? { item: pending.item, status: 'loading', durationSeconds: null, fading: false }
      : playback
        ? { item: playback.item, status: playback.status, durationSeconds: playback.durationSeconds, fading: false }
        : IDLE
    return {
      remote: true,
      state,
      getPosition: () => {
        if (pending || !playback) return 0
        const position = playback.status === 'playing' ? playback.positionSeconds + (Date.now() + serverOffset - playback.reportedAt) / 1000 : playback.positionSeconds
        return Math.max(0, playback.durationSeconds === null ? position : Math.min(position, playback.durationSeconds))
      },
      volume: 1,
      setVolume: noop,
      play: async (item) => {
        await send({ action: 'play', item })
        setPending({ item, until: Date.now() + REMOTE_START_MS })
      },
      pause: () => sendQuietly({ action: 'pause' }),
      resume: () => sendQuietly({ action: 'resume' }),
      seek: (seconds) => sendQuietly({ action: 'seek', positionSeconds: seconds }),
      stop: (fadeMs = 0) => {
        setPending(null)
        sendQuietly({ action: 'stop', fadeMs })
      },
      playRecordJingle: async () => {
        try {
          await send({ action: 'record' })
          return 'desk'
        } catch {
          return null
        }
      },
      stopRecordJingle: (fadeMs = 0) => {
        sendSoundCommand(tournamentId, { action: 'recordStop', fadeMs }).catch((err) => console.error(err))
      }
    }
  }, [remote, local, playback, pending, serverOffset, tournamentId])

  return <DeckContext.Provider value={deck}>{children}</DeckContext.Provider>
}
