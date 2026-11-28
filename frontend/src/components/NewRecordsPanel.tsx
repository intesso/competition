import { Box, Button, Chip, Stack, Typography, useTheme } from '@mui/material'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { useInterval, useLocalStorage } from 'usehooks-ts'
import { ApiContext } from '../contexts/ApiContext'
import { NewCompetitionRecord } from '../contexts/ApiContextInterface'
import { audioReady, unlockAudio } from '../lib/celebration'
import { parseError } from '../lib/common'
import { RecordCelebration } from './RecordCelebration'

export interface NewRecordsPanelProps {
  tournamentId: string
}

const DEMO: NewCompetitionRecord = {
  key: 'demo',
  categoryId: '',
  categoryName: '',
  recordName: 'Single Rope 4 x 30s Speed Relay (Right foot only)',
  recordGroup: 'SHOW U15',
  recordCondition: null,
  recordUnit: 'Sprünge',
  value: 296,
  improvement: 7,
  previous: { value: 289, teamName: 'Baar 4', clubName: 'TV Baar', eventName: 'SM Team Schaffhausen 2021' },
  performanceId: '',
  performanceName: '',
  performerName: 'Test-Team',
  clubName: 'Test-Verein',
  slotNumber: null,
  locationName: '',
  achievedAt: new Date().toISOString(),
  stillRecord: true,
  confirmed: true,
  confirmedRecordId: null
}

// Tournament queue master: new Swiss records of this tournament. Every new record (all planned judges
// submitted) is celebrated once with confetti + jingle; the master can confirm it.
export function NewRecordsPanel ({ tournamentId }: NewRecordsPanelProps) {
  const { listNewRecords, confirmNewRecord, removeRecord } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const theme = useTheme()
  const [records, setRecords] = useState([] as NewCompetitionRecord[])
  const [seen, setSeen] = useLocalStorage<string[]>(`seenRecords:${tournamentId}`, [])
  const [showing, setShowing] = useState(null as NewCompetitionRecord | null)
  const [soundOn, setSoundOn] = useState(audioReady())

  async function load () {
    if (!tournamentId) return
    try {
      const r = await listNewRecords(tournamentId)
      setRecords(r)
    } catch (err) {
      console.error(err)
    }
  }

  useEffect(() => { load() }, [tournamentId])
  useInterval(load, 3000)

  // celebrate the oldest not yet seen record
  useEffect(() => {
    if (showing) return
    const next = [...records].reverse().find(r => !seen.includes(r.key))
    if (next) setShowing(next)
  }, [records, seen, showing])

  function close () {
    if (showing && showing.key !== 'demo') setSeen([...seen, showing.key])
    setShowing(null)
  }

  async function confirm (r: NewCompetitionRecord) {
    try {
      await confirmNewRecord(tournamentId, r.performanceId, r.recordGroup)
      enqueueSnackbar(`Rekord bestätigt: ${r.performerName} ${r.value} ${r.recordUnit}`, { variant: 'success' })
      if (showing?.key === r.key) setShowing({ ...r, confirmed: true })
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

  async function enableSound () {
    setSoundOn(await unlockAudio())
  }

  async function demo () {
    await enableSound()
    setShowing({ ...DEMO, key: 'demo', achievedAt: new Date().toISOString() })
  }

  const box = { p: 2, border: '1px dashed grey', borderRadius: 1, marginBottom: '10px' }

  return (
    <Box component="div" sx={{ ...box, borderColor: records.length ? theme.palette.warning.main : 'grey' }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={1}>
        <h2 style={{ margin: 0 }}>Neue Schweizer-Rekorde</h2>
        <Stack direction="row" gap={1}>
          <Button size="small" variant={soundOn ? 'outlined' : 'contained'} color={soundOn ? 'success' : 'warning'} onClick={enableSound}>
            {soundOn ? 'Ton aktiv' : 'Ton aktivieren'}
          </Button>
          <Button size="small" variant="outlined" onClick={demo}>Test-Feier</Button>
          <Button size="small" href="/admin/records">Alle Rekorde</Button>
        </Stack>
      </Stack>

      {records.length === 0 &&
        <Typography sx={{ mt: 1, color: 'text.secondary' }}>
          Noch keine neuen Rekorde in diesem Turnier. Gezählt wird, sobald alle Wertungsrichter einer Performance abgegeben haben.
        </Typography>
      }

      {records.map(r => (
        <Box key={r.key} sx={{ mt: 1.5, p: 1.5, borderRadius: 1, background: theme.palette.action.hover }}>
          <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap">
            <Typography sx={{ fontSize: 34, fontWeight: 800, minWidth: 80, fontVariantNumeric: 'tabular-nums' }}>{r.value}</Typography>
            <Box sx={{ flex: 1, minWidth: 220 }}>
              <Typography sx={{ fontWeight: 700 }}>{r.performerName} <span style={{ fontWeight: 400 }}>({r.clubName})</span></Typography>
              <Typography variant="body2">{r.recordName} · {r.recordGroup}</Typography>
              <Typography variant="body2" color="text.secondary">
                bisher {r.previous.value} – {r.previous.teamName}, {r.previous.eventName} · Slot {r.slotNumber ?? '–'} {r.locationName}
              </Typography>
              {r.recordCondition && <Typography variant="body2" color="warning.main">Gilt nur, wenn: {r.recordCondition}</Typography>}
            </Box>
            <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
              <Chip size="small" color="success" label={`+${r.improvement}`} />
              {!r.stillRecord && <Chip size="small" label="überboten" />}
              {r.confirmed
                ? <Chip size="small" color="success" variant="outlined" label="bestätigt" onDelete={() => unconfirm(r)} />
                : <Button size="small" variant="contained" color="success" onClick={() => confirm(r)}>Bestätigen</Button>}
              <Button size="small" onClick={async () => { await enableSound(); setShowing(r) }}>Feiern</Button>
            </Stack>
          </Stack>
        </Box>
      ))}

      {showing &&
        <RecordCelebration
          record={showing}
          onClose={close}
          onConfirm={showing.key === 'demo' ? undefined : () => confirm(showing)}
        />
      }
    </Box>
  )
}
