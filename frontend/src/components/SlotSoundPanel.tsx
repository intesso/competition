import { Box, Button, Stack, Typography, useTheme } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useRef, useState } from 'react'
import { ApiContext } from '../contexts/ApiContext'
import { LiveRun, PerformanceMusic, SlotSound } from '../contexts/ApiContextInterface'
import { parseError } from '../lib/common'
import { getCategoryTitle } from '../lib/reportUtils'

export interface SlotSoundPanelProps {
  tournamentId: string
  slotNumber: number
  // the timed run of the slot as the server knows it, and how far the server clock is ahead of this device (ms)
  run: LiveRun | null
  serverOffset: number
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

// Sound of the current slot on the tournament queue dashboard. This device plays it (speaker laptop):
//   - counted disciplines and compulsory: the track of the category. For a counted discipline the run starts
//     with the start beep of the track; the server gets told where the track is, the public display follows.
//   - freestyle and show: the music each team handed in.
export function SlotSoundPanel ({ tournamentId, slotNumber, run, serverOffset }: SlotSoundPanelProps) {
  const { getSlotSound, getSoundUrl, startRun, stopRun, uploadMusic } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const theme = useTheme()
  const audio = useRef<HTMLAudioElement>(null)
  const [sound, setSound] = useState(null as SlotSound | null)
  // what is playing: 'track' or the performanceId of a music
  const [playing, setPlaying] = useState('')
  const [, setTick] = useState(0)

  async function load () {
    if (!tournamentId) return
    try {
      setSound(await getSlotSound(tournamentId))
    } catch (err) {
      console.error(err)
    }
  }

  // a new slot: whatever plays belongs to the old one
  useEffect(() => {
    audio.current?.pause()
    setPlaying('')
    setSound(null)
    load()
  }, [tournamentId, slotNumber])

  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 250)
    return () => window.clearInterval(timer)
  }, [])

  async function play (key: string, file: string, timed: boolean) {
    const player = audio.current
    if (!player) return
    try {
      player.src = getSoundUrl(file)
      player.currentTime = 0
      await player.play()
      setPlaying(key)
      if (timed) {
        // wait until the sound really runs, then tell the server where the track is
        const before = player.currentTime
        await new Promise<void>((resolve) => {
          const check = () => (player.currentTime !== before || player.paused ? resolve() : window.requestAnimationFrame(check))
          check()
        })
        if (!player.paused) await startRun(tournamentId, player.currentTime)
      }
    } catch (err) {
      setPlaying('')
      enqueueSnackbar(`Ton konnte nicht abgespielt werden: ${parseError(err)}`, { variant: 'error' })
    }
  }

  async function stop () {
    audio.current?.pause()
    setPlaying('')
    if (run) {
      try {
        await stopRun(tournamentId)
      } catch (err) {
        enqueueSnackbar(parseError(err), { variant: 'error' })
      }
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

  // where the music is: 0:42 / 2:15
  function position () {
    const player = audio.current
    if (!player) return ''
    const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
    return Number.isFinite(player.duration) ? `${clock(player.currentTime)} / ${clock(player.duration)}` : clock(player.currentTime)
  }

  function runStatus () {
    if (!run) return ''
    const now = Date.now() + serverOffset
    if (now < run.startAt) return `Start in ${formatSeconds((run.startAt - now) / 1000)}`
    if (run.endAt === null) return `läuft seit ${formatSeconds((now - run.startAt) / 1000)}`
    if (now < run.endAt) return `Lauf: noch ${formatSeconds((run.endAt - now) / 1000)}`
    return 'Zeit abgelaufen'
  }

  if (!sound || (!sound.track && sound.music.length === 0)) return null
  const track = sound.track
  const box = { p: 2, border: '1px dashed grey', borderRadius: 1, marginBottom: '10px' }

  return (
    <Box component="div" sx={{ ...box, borderColor: playing ? theme.palette.success.main : 'grey' }}>
      <h2 style={{ marginTop: 0 }}>Ton</h2>
      <audio ref={audio} preload="none" onEnded={() => setPlaying('')} />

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
            disabled={!track.exists || playing === 'track'}
            onClick={() => play('track', track.file, track.startSeconds !== null)}
          >
            Start
          </Button>
          <Button variant="outlined" color="error" size="large" startIcon={<StopIcon />} disabled={playing !== 'track' && !run} onClick={stop}>
            Stopp
          </Button>
        </Stack>
      )}

      {!track &&
        sound.music.map((music) => (
          <Stack key={music.performanceId} direction="row" alignItems="center" gap={2} flexWrap="wrap" sx={{ marginBottom: '6px' }}>
            <Box sx={{ flex: 1, minWidth: '240px' }}>
              <Typography sx={{ fontWeight: 700 }}>
                {music.locationName} · {music.performerName} <span style={{ fontWeight: 400 }}>({music.clubName})</span>
              </Typography>
              <Typography variant="body2" color={music.file ? 'text.secondary' : 'warning.main'}>
                {music.file ? musicName(music.file) : 'Keine Musik hinterlegt'}
              </Typography>
            </Box>
            {playing === music.performanceId && (
              <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }} aria-live="off">
                {position()}
              </Typography>
            )}
            <Button component="label" size="small">
              {music.file ? 'Ersetzen' : 'Musik wählen'}
              <input
                type="file"
                hidden
                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                onChange={(e) => {
                  upload(music, e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </Button>
            <Button
              variant="contained"
              color="success"
              size="large"
              startIcon={<PlayArrowIcon />}
              disabled={!music.file || playing === music.performanceId}
              onClick={() => music.file && play(music.performanceId, music.file, false)}
            >
              Musik starten
            </Button>
            <Button variant="outlined" color="error" size="large" startIcon={<StopIcon />} disabled={playing !== music.performanceId} onClick={stop}>
              Stopp
            </Button>
          </Stack>
        ))}
    </Box>
  )
}
