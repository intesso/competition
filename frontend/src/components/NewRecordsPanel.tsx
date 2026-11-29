import { Box, Button, Chip, Stack, Typography, useTheme } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { useInterval, useLocalStorage } from 'usehooks-ts'
import { ApiContext } from '../contexts/ApiContext'
import { NewCompetitionRecord } from '../contexts/ApiContextInterface'
import { playJingle, stopJingle } from '../lib/celebration'
import { parseError } from '../lib/common'

export interface NewRecordsPanelProps {
  tournamentId: string
  // the slot the tournament queue is at
  slotNumber: number
  // also list the records of the other slots, confirm records, try out the celebration
  all?: boolean
}

const DEMO_KEY = 'demo'

// New Swiss records on the tournament queue dashboard. A record is found as soon as all planned judges of a
// performance have submitted, so a slot can bring none or one per field. The speaker plays a record when the
// moment is right: this device plays the jingle (the sound file of the event set under /admin/music, else the
// built-in fanfare), the public displays show the record with confetti.
// Listed are the records of the current slot and those of other slots that were not played yet (the last judge
// may send after the queue has moved on).
export function NewRecordsPanel ({ tournamentId, slotNumber, all }: NewRecordsPanelProps) {
  const { listNewRecords, confirmNewRecord, removeRecord, celebrateRecord, stopCelebration, getRecordJingle, getSoundUrl } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const theme = useTheme()
  const [records, setRecords] = useState([] as NewCompetitionRecord[])
  const [played, setPlayed] = useLocalStorage<string[]>(`seenRecords:${tournamentId}`, [])
  // the record that is on the displays, and until when (time of this device)
  const [playing, setPlaying] = useState(null as { key: string, until: number } | null)
  // records played while the queue is at this slot stay listed (to stop or repeat them)
  const [kept, setKept] = useState([] as string[])
  // the sound file of the event for the jingle, null: the built-in fanfare
  const [jingle, setJingle] = useState(null as string | null)
  const [, setTick] = useState(0)

  // known before the click, so the sound starts with it
  async function loadJingle () {
    try {
      setJingle((await getRecordJingle()).file)
    } catch (err) {
      console.error(err)
    }
  }

  useEffect(() => {
    loadJingle()
    return () => stopJingle()
  }, [])
  useInterval(loadJingle, 30000)

  async function load () {
    if (!tournamentId) return
    try {
      setRecords(await listNewRecords(tournamentId))
    } catch (err) {
      console.error(err)
    }
  }

  useEffect(() => {
    setRecords([])
    setPlaying(null)
    stopJingle()
    load()
  }, [tournamentId])
  useInterval(load, 3000)

  useEffect(() => setKept([]), [tournamentId, slotNumber])

  // count down while a record is on the displays
  useInterval(
    () => {
      if (playing && Date.now() >= playing.until) {
        // a jingle longer than the record is on the displays fades out
        stopJingle(1000)
        setPlaying(null)
      }
      setTick((tick) => tick + 1)
    },
    playing ? 250 : null
  )

  async function play (key: string) {
    // the click allows the sound; display and jingle start together
    playJingle(jingle ? getSoundUrl(jingle) : null).then((sound) => {
      if (!sound) enqueueSnackbar('Der Jingle konnte auf diesem Gerät nicht abgespielt werden.', { variant: 'warning' })
      if (sound === 'fanfare' && jingle) {
        enqueueSnackbar('Die Jingle-Datei konnte nicht abgespielt werden, es läuft die Standard-Fanfare.', { variant: 'warning' })
        loadJingle()
      }
    })
    try {
      const { celebration, serverTime } = await celebrateRecord(tournamentId, key)
      if (!celebration) {
        stopJingle()
        enqueueSnackbar('Dieser Rekord besteht nicht mehr (Wertung geändert).', { variant: 'warning' })
        await load()
        return
      }
      setPlaying({ key, until: Date.now() + (celebration.until - serverTime) })
      setKept((keys) => (keys.includes(key) ? keys : [...keys, key]))
      if (key !== DEMO_KEY && !played.includes(key)) setPlayed([...played, key])
    } catch (err) {
      stopJingle()
      enqueueSnackbar(`Die Anzeigen wurden nicht erreicht: ${parseError(err)}`, { variant: 'error' })
    }
  }

  async function stop () {
    stopJingle(150)
    setPlaying(null)
    try {
      await stopCelebration(tournamentId)
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  async function confirm (r: NewCompetitionRecord) {
    try {
      await confirmNewRecord(tournamentId, r.performanceId, r.recordGroup)
      enqueueSnackbar(`Rekord bestätigt: ${r.performerName} ${r.value} ${r.recordUnit}`, { variant: 'success' })
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  async function unconfirm (r: NewCompetitionRecord) {
    if (!r.confirmedRecordId) return
    try {
      await removeRecord(r.confirmedRecordId)
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  function playButton (key: string, label: string, primary: boolean) {
    if (playing?.key === key) {
      return (
        <Button variant="outlined" color="error" size="large" startIcon={<StopIcon />} onClick={stop}>
          Stopp ({Math.max(0, Math.ceil((playing.until - Date.now()) / 1000))} s)
        </Button>
      )
    }
    return (
      <Button variant={primary ? 'contained' : 'outlined'} color="warning" size="large" startIcon={<PlayArrowIcon />} onClick={() => play(key)}>
        {label}
      </Button>
    )
  }

  const ofSlot = (r: NewCompetitionRecord) => r.slotNumber === slotNumber
  const waiting = (r: NewCompetitionRecord) => !played.includes(r.key)
  // current slot first, then what was not played yet, newest slot first
  const listed = records
    .filter((r) => all || ofSlot(r) || waiting(r) || kept.includes(r.key))
    .sort((a, b) => Number(ofSlot(b)) - Number(ofSlot(a)) || (b.slotNumber ?? 0) - (a.slotNumber ?? 0))
  if (!all && listed.length === 0) return null

  const box = { p: 2, border: '1px dashed grey', borderRadius: 1, marginBottom: '10px' }

  return (
    <Box component="div" sx={{ ...box, borderColor: listed.some(waiting) ? theme.palette.warning.main : 'grey' }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={1}>
        <h2 style={{ margin: 0 }}>Neue Schweizer-Rekorde</h2>
        {all && (
          <Stack direction="row" gap={1} alignItems="center">
            {playButton(DEMO_KEY, 'Test', false)}
            <Button size="small" href="/admin/records">
              Alle Rekorde
            </Button>
          </Stack>
        )}
      </Stack>

      {listed.length === 0 && (
        <Typography sx={{ mt: 1, color: 'text.secondary' }}>
          Noch keine neuen Rekorde in diesem Turnier. Ein Rekord erscheint, sobald alle Wertungsrichter einer Performance
          abgegeben haben.
        </Typography>
      )}

      {listed.map((r) => (
        <Box key={r.key} sx={{ mt: 1.5, p: 1.5, borderRadius: 1, background: theme.palette.action.hover }}>
          <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap">
            <Typography sx={{ fontSize: 34, fontWeight: 800, minWidth: 80, fontVariantNumeric: 'tabular-nums' }}>{r.value}</Typography>
            <Box sx={{ flex: 1, minWidth: 220 }}>
              <Typography sx={{ fontWeight: 700 }}>
                {r.locationName && `${r.locationName} · `}
                {r.performerName} <span style={{ fontWeight: 400 }}>({r.clubName})</span>
              </Typography>
              <Typography variant="body2">
                {r.recordName} · {r.recordGroup}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                bisher {r.previous.value} – {r.previous.teamName}, {r.previous.eventName}
                {!ofSlot(r) && ` · Slot ${r.slotNumber ?? '–'}`}
              </Typography>
              {r.recordCondition && (
                <Typography variant="body2" color="warning.main">
                  Gilt nur, wenn: {r.recordCondition}
                </Typography>
              )}
            </Box>
            <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
              <Chip size="small" color="success" label={`+${r.improvement}`} />
              {!r.stillRecord && <Chip size="small" label="überboten" />}
              {!waiting(r) && playing?.key !== r.key && <Chip size="small" variant="outlined" label="abgespielt" />}
              {all &&
                (r.confirmed
                  ? (
                  <Chip size="small" color="success" variant="outlined" label="bestätigt" onDelete={() => unconfirm(r)} />
                    )
                  : (
                  <Button size="small" variant="contained" color="success" onClick={() => confirm(r)}>
                    Bestätigen
                  </Button>
                    ))}
              {playButton(r.key, waiting(r) ? 'Rekord abspielen' : 'Nochmals', waiting(r))}
            </Stack>
          </Stack>
        </Box>
      ))}

      {playing && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }} aria-live="polite">
          Der Rekord läuft auf den Anzeigen.
        </Typography>
      )}
    </Box>
  )
}
