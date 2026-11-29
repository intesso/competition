import { Box, Button, Container, FormControl, InputLabel, MenuItem, Select, Stack, Typography } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import { useContext, useEffect, useRef, useState } from 'react'
import { useSnackbar } from 'notistack'
import { useLocalStorage } from 'usehooks-ts'
import { ApiContext } from '../../contexts/ApiContext'
import { PerformanceMusic, SoundFile, Tournament } from '../../contexts/ApiContextInterface'
import { musicName } from '../../components/SlotSoundPanel'
import { playJingle, stopJingle } from '../../lib/celebration'
import { compareNatural, parseError } from '../../lib/common'
import { getCategoryTitle } from '../../lib/reportUtils'

const JINGLE = 'jingle'
const JINGLES = 'jingles'

// The sound the event brings along:
//   - the jingle of a new record: the built-in fanfare, or a sound file of the event in its place
//   - the jingles of the jingle board (walk-in, fanfare, anthem …), played from the dashboard or the sound desk
//   - the music the teams hand in for freestyle and show: one file per performance, in the order of the tournament
//     plan. The tournament queue dashboard plays it when the slot is on. Disciplines with a track of their own
//     (speed, compulsory) are not listed.
export function Music () {
  const { listTournaments, listMusic, uploadMusic, removeMusic, getSoundUrl, getRecordJingle, uploadRecordJingle, removeRecordJingle, getSoundLibrary, uploadJingle: uploadBoardJingle, removeJingle } =
    useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const audio = useRef<HTMLAudioElement>(null)
  const [tournaments, setTournaments] = useState([] as Tournament[])
  const [tournamentId, setTournamentId] = useLocalStorage('tournamentId', '')
  const [music, setMusic] = useState([] as PerformanceMusic[])
  const [busy, setBusy] = useState('')
  const [playing, setPlaying] = useState('')
  // the sound file of the event for the record jingle, null: the built-in fanfare
  const [jingle, setJingle] = useState(null as string | null)

  // the jingles of the jingle board
  const [jingles, setJingles] = useState([] as SoundFile[])

  async function loadJingles () {
    try {
      setJingles((await getSoundLibrary()).jingles)
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  async function addJingles (files: FileList | null) {
    if (!files || files.length === 0) return
    setBusy(JINGLES)
    for (const file of Array.from(files)) {
      try {
        await uploadBoardJingle(file)
      } catch (err) {
        enqueueSnackbar(`${file.name}: ${parseError(err)}`, { variant: 'error' })
      }
    }
    await loadJingles()
    setBusy('')
  }

  async function deleteJingle (sound: SoundFile) {
    if (!window.confirm(`Jingle «${sound.name}» entfernen?`)) return
    if (playing === sound.file) stop()
    try {
      await removeJingle(sound.file)
      await loadJingles()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  async function loadJingle () {
    try {
      setJingle((await getRecordJingle()).file)
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  useEffect(() => {
    loadJingle()
    loadJingles()
    return () => stopJingle()
  }, [])

  async function uploadJingle (file: File | undefined) {
    if (!file) return
    stop()
    setBusy(JINGLE)
    try {
      await uploadRecordJingle(file)
      enqueueSnackbar('Rekord-Jingle gespeichert', { variant: 'success' })
      await loadJingle()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
    setBusy('')
  }

  async function resetJingle () {
    if (!jingle || !window.confirm(`«${musicName(jingle)}» entfernen und wieder die Standard-Fanfare verwenden?`)) return
    stop()
    try {
      await removeRecordJingle()
      await loadJingle()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  // the same way the tournament queue dashboard plays it
  async function listenJingle () {
    stop()
    setPlaying(JINGLE)
    const sound = await playJingle(jingle ? getSoundUrl(jingle) : null, () => setPlaying((key) => (key === JINGLE ? '' : key)))
    if (!sound) {
      setPlaying('')
      enqueueSnackbar('Der Jingle konnte auf diesem Gerät nicht abgespielt werden.', { variant: 'warning' })
    } else if (sound === 'fanfare' && jingle) {
      enqueueSnackbar('Die Jingle-Datei konnte nicht abgespielt werden, es läuft die Standard-Fanfare.', { variant: 'warning' })
    }
  }

  async function load () {
    if (!tournamentId) return
    try {
      setMusic(await listMusic(tournamentId))
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  useEffect(() => {
    listTournaments()
      .then(setTournaments)
      .catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }, [])

  useEffect(() => {
    audio.current?.pause()
    setPlaying('')
    setMusic([])
    load()
  }, [tournamentId])

  async function upload (item: PerformanceMusic, file: File | undefined) {
    if (!file) return
    setBusy(item.performanceId)
    try {
      await uploadMusic(tournamentId, item.performanceId, file)
      enqueueSnackbar(`Musik für ${item.performerName} gespeichert`, { variant: 'success' })
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
    setBusy('')
  }

  async function remove (item: PerformanceMusic) {
    if (!window.confirm(`Musik von ${item.performerName} entfernen?`)) return
    if (playing === item.performanceId) stop()
    try {
      await removeMusic(tournamentId, item.performanceId)
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  // key: what the Stopp button belongs to
  async function listen (key: string, file: string | null) {
    const player = audio.current
    if (!player || !file) return
    stopJingle()
    try {
      player.src = getSoundUrl(file)
      await player.play()
      setPlaying(key)
    } catch (err) {
      setPlaying('')
      enqueueSnackbar(`Ton konnte nicht abgespielt werden: ${parseError(err)}`, { variant: 'error' })
    }
  }

  function stop () {
    audio.current?.pause()
    stopJingle()
    setPlaying('')
  }

  const sorted = [...music].sort((a, b) => (a.slotNumber ?? 0) - (b.slotNumber ?? 0) || compareNatural(a.locationName, b.locationName))
  const missing = sorted.filter((item) => !item.file).length
  const box = { p: 1.5, border: '1px dashed grey', borderRadius: 1, marginBottom: '8px' }

  return (
    <Container>
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Musik
      </Typography>

      <Typography variant={'h5'} sx={{ marginTop: '18px', marginBottom: '8px' }}>
        Rekord-Jingle
      </Typography>
      <Box sx={box}>
        <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap">
          <Box sx={{ flex: 1, minWidth: '240px' }}>
            <Typography sx={{ fontWeight: 700 }}>{jingle ? musicName(jingle) : 'Standard-Fanfare (eingebaut)'}</Typography>
            <Typography variant="body2" color="text.secondary">
              Läuft auf dem Rechner des Turnier Queue Dashboards, wenn ein neuer Rekord abgespielt wird. Der Rekord steht 15
              Sekunden auf den Anzeigen; eine längere Datei wird danach ausgeblendet.
            </Typography>
          </Box>
          <Button component="label" disabled={busy === JINGLE}>
            {busy === JINGLE ? 'Lädt hoch …' : jingle ? 'Ersetzen' : 'Eigene Datei wählen'}
            <input
              type="file"
              hidden
              accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
              onChange={(e) => {
                uploadJingle(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </Button>
          {playing === JINGLE
            ? (
            <Button color="error" startIcon={<StopIcon />} onClick={stop}>
              Stopp
            </Button>
              )
            : (
            <Button startIcon={<PlayArrowIcon />} onClick={listenJingle}>
              Anhören
            </Button>
              )}
          {jingle && (
            <Button color="error" onClick={resetJingle}>
              Zurück zum Standard
            </Button>
          )}
        </Stack>
      </Box>

      <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={1} sx={{ marginTop: '26px', marginBottom: '8px' }}>
        <Typography variant={'h5'}>Jingles</Typography>
        <Button component="label" variant="contained" disabled={busy === JINGLES}>
          {busy === JINGLES ? 'Lädt hoch …' : 'Jingles hinzufügen'}
          <input
            type="file"
            hidden
            multiple
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
            onChange={(e) => {
              addJingles(e.target.files)
              e.target.value = ''
            }}
          />
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ marginBottom: '8px' }}>
        Töne rund um den Wettkampf (Einmarsch, Fanfare, Hymne …). Sie erscheinen als Knöpfe im Turnier Queue Dashboard und am
        Ton-Pult. Die übrigen Dateien des Ton-Ordners sind dort ebenfalls abspielbar.
      </Typography>
      {jingles.length === 0 && (
        <Typography color="text.secondary" sx={{ marginBottom: '8px' }}>
          Noch keine Jingles.
        </Typography>
      )}
      {jingles.map((sound) => (
        <Box key={sound.file} sx={box}>
          <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap">
            <Typography sx={{ flex: 1, minWidth: '240px', fontWeight: 700 }}>{sound.name}</Typography>
            {playing === sound.file
              ? (
              <Button color="error" startIcon={<StopIcon />} onClick={stop}>
                Stopp
              </Button>
                )
              : (
              <Button startIcon={<PlayArrowIcon />} onClick={() => listen(sound.file, sound.file)}>
                Anhören
              </Button>
                )}
            <Button color="error" onClick={() => deleteJingle(sound)}>
              Entfernen
            </Button>
          </Stack>
        </Box>
      ))}

      <Typography variant={'h5'} sx={{ marginTop: '26px' }}>
        Musik der Teams
      </Typography>

      <FormControl fullWidth margin="normal">
        <InputLabel id="tournamentId">Wettkampf</InputLabel>
        <Select labelId="tournamentId" value={tournamentId} label="Wettkampf" onChange={(e) => setTournamentId(e.target.value)}>
          {tournaments.map((tournament) => (
            <MenuItem key={tournament.id} value={tournament.id}>
              {tournament.tournamentName}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      <Typography sx={{ marginBottom: '10px' }} color={missing ? 'warning.main' : 'text.secondary'}>
        {sorted.length === 0
          ? 'In diesem Wettkampf gibt es keine Performance, die eigene Musik braucht.'
          : `${sorted.length - missing} von ${sorted.length} Performances haben Musik${missing ? `, ${missing} fehlen noch` : ''}.`}
      </Typography>
      <audio ref={audio} preload="none" onEnded={() => setPlaying('')} />

      {sorted.map((item) => (
        <Box key={item.performanceId} sx={box}>
          <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap">
            <Typography sx={{ minWidth: '90px', fontVariantNumeric: 'tabular-nums' }} color="text.secondary">
              Slot {item.slotNumber ?? '–'} · {item.locationName}
            </Typography>
            <Box sx={{ flex: 1, minWidth: '240px' }}>
              <Typography sx={{ fontWeight: 700 }}>
                {item.performerName} <span style={{ fontWeight: 400 }}>({item.clubName})</span>
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {getCategoryTitle(item.categoryName)}
              </Typography>
              <Typography variant="body2" color={item.file ? 'text.primary' : 'warning.main'}>
                {item.file ? musicName(item.file) : 'Keine Musik hinterlegt'}
              </Typography>
            </Box>
            <Button component="label" variant={item.file ? 'text' : 'contained'} disabled={busy === item.performanceId}>
              {busy === item.performanceId ? 'Lädt hoch …' : item.file ? 'Ersetzen' : 'Musik wählen'}
              <input
                type="file"
                hidden
                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                onChange={(e) => {
                  upload(item, e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </Button>
            {item.file &&
              (playing === item.performanceId
                ? (
                <Button color="error" startIcon={<StopIcon />} onClick={stop}>
                  Stopp
                </Button>
                  )
                : (
                <Button startIcon={<PlayArrowIcon />} onClick={() => listen(item.performanceId, item.file)}>
                  Anhören
                </Button>
                  ))}
            {item.file && (
              <Button color="error" onClick={() => remove(item)}>
                Entfernen
              </Button>
            )}
          </Stack>
        </Box>
      ))}
    </Container>
  )
}
