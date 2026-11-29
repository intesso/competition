import { Alert, Box, Button, Chip, Container, FormControl, InputLabel, MenuItem, Select, Stack, Typography, useTheme } from '@mui/material'
import VolumeUpIcon from '@mui/icons-material/VolumeUp'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { useInterval, useLocalStorage } from 'usehooks-ts'
import { JingleBoard } from '../../components/JingleBoard'
import { NewRecordsPanel } from '../../components/NewRecordsPanel'
import { musicName, SlotSoundPanel } from '../../components/SlotSoundPanel'
import { SoundDeckProvider } from '../../components/SoundDeck'
import { ApiContext } from '../../contexts/ApiContext'
import { LiveSlotView, PerformanceMusic, Tournament } from '../../contexts/ApiContextInterface'
import { stopJingle, unlockAudio } from '../../lib/celebration'
import { compareNatural, parseError } from '../../lib/common'
import { deviceId } from '../../lib/deviceId'
import { getCategoryTitle } from '../../lib/reportUtils'
import * as engine from '../../lib/soundEngine'

const UPCOMING = 8

// The sound desk: everything that makes sound, for the notebook that is connected to the sound system.
// It follows the tournament queue by itself. While it is open, the tournament queue dashboard does not play on
// its own computer any more: what is started there (track, music, record jingle) plays here.
export function SoundDesk () {
  const { listTournaments, listMusic, serverBaseUrl } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const theme = useTheme()
  const [tournaments, setTournaments] = useState([] as Tournament[])
  const [tournamentId, setTournamentId] = useLocalStorage('tournamentId', '')
  // browsers only play sound after a click on the page: the desk is switched on by hand
  const [on, setOn] = useState(false)
  const [live, setLive] = useState(null as LiveSlotView | null)
  const [connected, setConnected] = useState(false)
  const [connection, setConnection] = useState(0)
  const [serverOffset, setServerOffset] = useState(0)
  const [music, setMusic] = useState([] as PerformanceMusic[])

  useEffect(() => {
    listTournaments()
      .then(setTournaments)
      .catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }, [])

  // follow the queue; as a sound desk only once it is switched on
  useEffect(() => {
    setLive(null)
    setConnected(false)
    if (!tournamentId || typeof EventSource === 'undefined') return
    const events = new EventSource(`${serverBaseUrl}/api/live/${tournamentId}/events?device=${deviceId}${on ? '&sound=1' : ''}`)
    events.onopen = () => {
      setConnected(true)
      setConnection((count) => count + 1)
    }
    events.onerror = () => setConnected(false)
    events.onmessage = (event) => {
      try {
        const view = JSON.parse(event.data) as LiveSlotView
        if (view.serverTime) setServerOffset(view.serverTime - Date.now())
        setLive(view)
      } catch (err) {
        console.error(err)
      }
    }
    return () => events.close()
  }, [tournamentId, on])

  async function loadMusic () {
    if (!tournamentId) return
    try {
      setMusic(await listMusic(tournamentId))
    } catch (err) {
      console.error(err)
    }
  }
  useEffect(() => {
    setMusic([])
    loadMusic()
  }, [tournamentId, live?.slotNumber])
  useInterval(loadMusic, 30000)

  async function switchOn () {
    if (!(await unlockAudio())) enqueueSnackbar('Dieser Browser gibt den Ton nicht frei.', { variant: 'warning' })
    setOn(true)
  }

  // a desk that is off makes no sound
  function switchOff () {
    engine.stop()
    stopJingle()
    setOn(false)
  }

  const slotNumber = live?.slotNumber ?? null
  const upcoming = music
    .filter((item) => slotNumber !== null && (item.slotNumber ?? 0) > slotNumber)
    .sort((a, b) => (a.slotNumber ?? 0) - (b.slotNumber ?? 0) || compareNatural(a.locationName, b.locationName))
    .slice(0, UPCOMING)
  const box = { p: 2, border: '1px dashed grey', borderRadius: 1, marginBottom: '10px' }

  return (
    <Container sx={{ paddingBottom: '30px' }}>
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Ton-Pult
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

      {!on && (
        <Box sx={{ ...box, textAlign: 'center', borderColor: theme.palette.warning.main }}>
          <Typography sx={{ marginBottom: '12px' }}>
            Dieses Notebook spielt den Ton des Wettkampfs ab: Tracks, Musik der Teams, Rekord-Jingle und Jingles. Was im Turnier
            Queue Dashboard gestartet wird, läuft dann hier.
          </Typography>
          <Button variant="contained" color="success" size="large" startIcon={<VolumeUpIcon />} disabled={!tournamentId} onClick={switchOn}>
            Ton-Pult einschalten
          </Button>
        </Box>
      )}

      {on && tournamentId && (
        <SoundDeckProvider
          tournamentId={tournamentId}
          remote={false}
          playback={live?.sound.playback ?? null}
          serverOffset={serverOffset}
          connection={connection}
          command={live?.sound.command ?? null}
        >
          <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" sx={{ marginBottom: '10px' }}>
            <Chip color={connected ? 'success' : 'error'} label={connected ? 'eingeschaltet · mit dem Server verbunden' : 'keine Verbindung zum Server'} />
            <Button size="small" onClick={switchOff}>
              Ausschalten
            </Button>
          </Stack>
          {!connected && (
            <Alert severity="error" sx={{ marginBottom: '10px' }}>
              Ohne Verbindung folgt das Ton-Pult der Queue nicht und führt nichts aus, was im Dashboard gestartet wird. Was hier
              gestartet wird, läuft weiter.
            </Alert>
          )}
          {(live?.sound.desks ?? 0) > 1 && (
            <Alert severity="warning" sx={{ marginBottom: '10px' }}>
              {live?.sound.desks} Ton-Pulte sind eingeschaltet. Was im Dashboard gestartet wird, läuft auf allen. Schalte die anderen aus.
            </Alert>
          )}

          <Box sx={{ ...box, borderColor: theme.palette.primary.main }}>
            <h2 style={{ marginTop: 0 }}>Aktuell{slotNumber !== null ? `: Slot ${slotNumber}` : ''}</h2>
            {live && live.performances.length === 0 && <Typography color="text.secondary">Die Queue steht auf keinem Slot.</Typography>}
            {[...(live?.performances ?? [])]
              .sort((a, b) => compareNatural(a.locationName, b.locationName))
              .map((performance) => (
                <Typography key={performance.performanceId}>
                  <span style={{ display: 'inline-block', minWidth: '48px', opacity: 0.7 }}>{performance.locationName}</span>
                  <b>{performance.performerName}</b> ({performance.clubName}) · {getCategoryTitle(performance.categoryName)}
                </Typography>
              ))}
          </Box>

          {slotNumber !== null && (
            <SlotSoundPanel tournamentId={tournamentId} slotNumber={slotNumber} run={live?.run ?? null} serverOffset={serverOffset} note={<span />} />
          )}

          {slotNumber !== null && (
            <NewRecordsPanel
              tournamentId={tournamentId}
              slotNumber={slotNumber}
              celebration={live?.celebration ?? null}
              celebrated={live?.celebrated}
              serverOffset={serverOffset}
            />
          )}

          <JingleBoard />

          {upcoming.length > 0 && (
            <Box sx={box}>
              <h2 style={{ marginTop: 0 }}>Kommende Musik</h2>
              {upcoming.map((item) => (
                <Typography key={item.performanceId} color={item.file ? 'text.primary' : 'warning.main'}>
                  <span style={{ display: 'inline-block', minWidth: '110px', opacity: 0.7 }}>
                    Slot {item.slotNumber ?? '–'} · {item.locationName}
                  </span>
                  <b>{item.performerName}</b> · {item.file ? musicName(item.file) : 'Keine Musik hinterlegt'}
                </Typography>
              ))}
            </Box>
          )}
        </SoundDeckProvider>
      )}
    </Container>
  )
}
