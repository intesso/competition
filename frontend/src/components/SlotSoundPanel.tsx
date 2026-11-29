import { Box, Button, Stack, Typography, useTheme } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import { useSnackbar } from 'notistack'
import { ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { ApiContext } from '../contexts/ApiContext'
import { LiveRun, PerformanceMusic, SlotSound, SoundItem } from '../contexts/ApiContextInterface'
import { parseError } from '../lib/common'
import { getCategoryTitle } from '../lib/reportUtils'
import { formatClock, PlayerBar } from './PlayerBar'
import { useDeck, useTick } from './SoundDeck'

export interface SlotSoundPanelProps {
  tournamentId: string
  slotNumber: number
  // the timed run of the slot as the server knows it, and how far the server clock is ahead of this device (ms)
  run: LiveRun | null
  serverOffset: number
  // shown next to the title (where the sound plays)
  note?: ReactNode
}

// the name the team gave its music (stored as <performanceId>__<name>)
export function musicName (file: string) {
  const name = file.split('/').pop() || file
  return name.includes('__') ? name.slice(name.indexOf('__') + 2) : name
}

export function formatSeconds (seconds: number) {
  const s = Math.max(0, Math.ceil(seconds))
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`
}

// how long a sound file is, read from its header (null until known)
function useDuration (url: string | null) {
  const [duration, setDuration] = useState(null as number | null)
  useEffect(() => {
    setDuration(null)
    if (!url) return
    const probe = new Audio()
    probe.preload = 'metadata'
    probe.onloadedmetadata = () => setDuration(Number.isFinite(probe.duration) ? probe.duration : null)
    probe.src = url
    return () => {
      probe.onloadedmetadata = null
      probe.removeAttribute('src')
      probe.load()
    }
  }, [url])
  return duration
}

// Sound of the current slot. The deck plays it: this device, or the sound desk on another notebook.
//   - counted disciplines and compulsory: the track of the category. For a counted discipline the run starts
//     with the start beep of the track; the server gets told where the track is, the public display follows.
//   - freestyle and show: the music each team handed in.
// Below it the player for whatever is playing (also a jingle).
export function SlotSoundPanel ({ tournamentId, slotNumber, run, serverOffset, note }: SlotSoundPanelProps) {
  const { getSlotSound, stopRun, uploadMusic } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const theme = useTheme()
  const deck = useDeck()
  const [sound, setSound] = useState(null as SlotSound | null)
  const first = useRef(true)
  useTick(!!run)

  async function load () {
    if (!tournamentId) return
    try {
      setSound(await getSlotSound(tournamentId))
    } catch (err) {
      console.error(err)
    }
  }

  useEffect(() => {
    setSound(null)
    load()
    // a new slot: the track of the old one has nothing to say any more (music and jingles play on).
    // A sound desk looks after itself.
    if (!first.current && !deck.remote && deck.state.item?.timed) deck.stop()
    first.current = false
  }, [tournamentId, slotNumber])

  async function play (item: SoundItem) {
    try {
      await deck.play(item)
    } catch (err) {
      enqueueSnackbar(`Ton konnte nicht abgespielt werden: ${parseError(err)}`, { variant: 'error' })
    }
  }

  // also ends a run whose track is not playing any more (page loaded again, track over)
  function stopTrack () {
    if (deck.state.item?.timed) {
      deck.stop()
    } else if (run) {
      stopRun(tournamentId).catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
    }
  }

  async function upload (music: PerformanceMusic, file: File | undefined) {
    if (!file) return
    try {
      await uploadMusic(tournamentId, music.performanceId, file)
      enqueueSnackbar(`Musik für ${music.performerName} gespeichert`, { variant: 'success' })
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  function runStatus () {
    if (!run) return ''
    const now = Date.now() + serverOffset
    if (now < run.startAt) return `Start in ${formatSeconds((run.startAt - now) / 1000)}`
    if (run.endAt === null) return `läuft seit ${formatSeconds((now - run.startAt) / 1000)}`
    if (now < run.endAt) return `Lauf: noch ${formatSeconds((run.endAt - now) / 1000)}`
    return 'Zeit abgelaufen'
  }

  const { item, status } = deck.state
  const track = sound?.track ?? null
  const music = track ? [] : sound?.music ?? []
  if (!track && music.length === 0 && !item && !note) return null
  // one sound at a time: what is playing has to be stopped before something else starts (a jingle may be replaced)
  const busy = !!item && item.kind !== 'jingle' && status !== 'paused'
  const trackKey = track ? `track|${track.file}` : ''
  const box = { p: 2, border: '1px dashed grey', borderRadius: 1, marginBottom: '10px' }

  return (
    <Box component="div" sx={{ ...box, borderColor: item ? theme.palette.success.main : 'grey' }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={1} sx={{ marginBottom: '10px' }}>
        <h2 style={{ margin: 0 }}>Ton</h2>
        {note}
      </Stack>

      {track && (
        <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap">
          <Box sx={{ flex: 1, minWidth: '240px' }}>
            <Typography sx={{ fontWeight: 700 }}>{getCategoryTitle(track.categoryName)}</Typography>
            <Typography variant="body2" color="text.secondary">
              {musicName(track.file)}
              {track.durationSeconds !== null && ` · ${formatSeconds(track.durationSeconds)}`}
              {track.sectionSeconds !== null && track.durationSeconds !== null && ` (${Math.round(track.durationSeconds / track.sectionSeconds)} × ${track.sectionSeconds} s)`}
            </Typography>
            {!track.exists && (
              <Typography variant="body2" color="error.main">
                Die Datei fehlt im Ton-Ordner des Servers: {track.file}
              </Typography>
            )}
          </Box>
          <Typography sx={{ minWidth: '150px', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }} aria-live="off">
            {runStatus()}
          </Typography>
          <Button
            variant="contained"
            color="success"
            size="large"
            startIcon={<PlayArrowIcon />}
            disabled={!track.exists || busy || item?.key === trackKey}
            onClick={() => play({ key: trackKey, kind: 'track', title: `${getCategoryTitle(track.categoryName)} · ${musicName(track.file)}`, file: track.file, timed: track.startSeconds !== null })}
          >
            Start
          </Button>
          {track.startSeconds !== null && (
            <Button variant="outlined" color="error" size="large" startIcon={<StopIcon />} disabled={item?.key !== trackKey && !run} onClick={stopTrack}>
              Stopp
            </Button>
          )}
        </Stack>
      )}

      {music.map((entry) => (
        <MusicRow key={entry.performanceId} music={entry} busy={busy} onPlay={play} onUpload={upload} />
      ))}

      {sound && !track && music.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          Dieser Slot hat keinen eigenen Ton.
        </Typography>
      )}

      <PlayerBar />
    </Box>
  )
}

interface MusicRowProps {
  music: PerformanceMusic
  busy: boolean
  onPlay: (item: SoundItem) => void
  onUpload: (music: PerformanceMusic, file: File | undefined) => void
}

// the music of one performance: what is there, how long it is, start
function MusicRow ({ music, busy, onPlay, onUpload }: MusicRowProps) {
  const { getSoundUrl } = useContext(ApiContext)
  const deck = useDeck()
  const duration = useDuration(music.file ? getSoundUrl(music.file) : null)
  const playing = deck.state.item?.key === music.performanceId
  return (
    <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap" sx={{ marginBottom: '6px' }}>
      <Box sx={{ flex: 1, minWidth: '240px' }}>
        <Typography sx={{ fontWeight: 700 }}>
          {music.locationName} · {music.performerName} <span style={{ fontWeight: 400 }}>({music.clubName})</span>
        </Typography>
        <Typography variant="body2" color={music.file ? 'text.secondary' : 'warning.main'}>
          {music.file ? musicName(music.file) : 'Keine Musik hinterlegt'}
          {duration !== null && ` · ${formatClock(duration)}`}
        </Typography>
      </Box>
      <Button component="label" size="small" disabled={playing}>
        {music.file ? 'Ersetzen' : 'Musik wählen'}
        <input
          type="file"
          hidden
          accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
          onChange={(e) => {
            onUpload(music, e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </Button>
      <Button
        variant="contained"
        color="success"
        size="large"
        startIcon={<PlayArrowIcon />}
        disabled={!music.file || busy || playing}
        onClick={() => {
          if (music.file) onPlay({ key: music.performanceId, kind: 'music', title: `${music.performerName} · ${musicName(music.file)}`, file: music.file, timed: false })
        }}
      >
        {playing ? 'läuft' : 'Musik starten'}
      </Button>
    </Stack>
  )
}
