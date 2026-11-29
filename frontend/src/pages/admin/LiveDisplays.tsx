import {
  Box,
  Button,
  Checkbox,
  Container,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography
} from '@mui/material'
import DeleteIcon from '@mui/icons-material/Delete'
import { useContext, useEffect, useState } from 'react'
import { useSnackbar } from 'notistack'
import { useLocalStorage } from 'usehooks-ts'
import { ApiContext } from '../../contexts/ApiContext'
import { LiveDisplayConfig, LiveScreen, LiveScreenSetting, Location, Tournament } from '../../contexts/ApiContextInterface'
import { compareNatural, parseError } from '../../lib/common'

// Sets up the public live displays (beamers) of a tournament:
//   - which display shows which fields; every display is opened on its beamer computer with its own address (/display/<key>)
//   - which screen is shown for which disciplines (per judging rule)
export function LiveDisplays () {
  const { listTournaments, listLocations, listLiveDisplays, saveLiveDisplays, listLiveScreens, saveLiveScreens } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [tournaments, setTournaments] = useState([] as Tournament[])
  const [tournamentId, setTournamentId] = useLocalStorage('tournamentId', '')
  const [fields, setFields] = useState([] as string[])
  const [displays, setDisplays] = useState([] as LiveDisplayConfig[])
  const [screens, setScreens] = useState([] as LiveScreenSetting[])
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    listTournaments()
      .then(setTournaments)
      .catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }, [])

  useEffect(() => {
    const fetchData = async () => {
      if (!tournamentId) return
      const locations: Location[] = await listLocations(tournamentId)
      setFields(locations.map((l) => l.locationName).sort(compareNatural))
      setDisplays(await listLiveDisplays(tournamentId))
      setScreens(await listLiveScreens(tournamentId))
      setDirty(false)
    }
    fetchData().catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }, [tournamentId])

  function change (next: LiveDisplayConfig[]) {
    setDisplays(next)
    setDirty(true)
  }

  function nextKey () {
    let n = 1
    while (displays.some((d) => d.displayKey === String(n))) n++
    return String(n)
  }

  // split the fields evenly over the given number of displays, e.g. 8 fields on 2 displays: F1-F4 and F5-F8
  function preset (count: number) {
    const size = Math.ceil(fields.length / count)
    change(
      Array.from({ length: count }, (_, i) => ({
        displayKey: String(i + 1),
        displayName: count === 1 ? 'Alle Felder' : `Anzeige ${i + 1}`,
        locations: fields.slice(i * size, (i + 1) * size)
      })).filter((d) => d.locations.length > 0)
    )
  }

  function update (index: number, patch: Partial<LiveDisplayConfig>) {
    change(displays.map((d, i) => (i === index ? { ...d, ...patch } : d)))
  }

  function toggleField (index: number, field: string, checked: boolean) {
    const current = displays[index].locations
    // fields keep their natural order (F1, F2, …), that is also the order on the display
    const locations = (checked ? [...current, field] : current.filter((f) => f !== field)).sort(compareNatural)
    update(index, { locations })
  }

  function changeScreen (judgingRuleId: string, screen: LiveScreen) {
    setScreens(screens.map((s) => (s.judgingRuleId === judgingRuleId ? { ...s, screen } : s)))
    setDirty(true)
  }

  async function save () {
    try {
      setDisplays(await saveLiveDisplays(tournamentId, displays))
      // only what differs from the default of a judging rule is stored
      const changed = Object.fromEntries(screens.filter((s) => s.screen !== s.defaultScreen).map((s) => [s.judgingRuleId, s.screen]))
      setScreens(await saveLiveScreens(tournamentId, changed))
      setDirty(false)
      enqueueSnackbar('Anzeigen gespeichert', { variant: 'success' })
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  const unassigned = fields.filter((f) => !displays.some((d) => d.locations.includes(f)))
  const twice = fields.filter((f) => displays.filter((d) => d.locations.includes(f)).length > 1)
  const box = { p: 2, border: '1px dashed grey', borderRadius: 1, marginBottom: '10px' }

  return (
    <Container>
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Live-Anzeigen (Beamer)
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

      <Typography variant="h6" sx={{ marginTop: '10px' }}>
        Anzeigen und Felder
      </Typography>
      <Typography sx={{ marginBottom: '10px' }} color="text.secondary">
        Jede Anzeige zeigt die Performances des aktuellen Slots auf ihren Feldern. Ohne Einrichtung zeigt <b>/display</b> alle
        Felder.
      </Typography>

      <Stack direction="row" gap={1} flexWrap="wrap" sx={{ marginBottom: '10px' }}>
        <Button variant="outlined" onClick={() => preset(1)} disabled={!fields.length}>
          1 Anzeige mit allen {fields.length} Feldern
        </Button>
        <Button variant="outlined" onClick={() => preset(2)} disabled={fields.length < 2}>
          2 Anzeigen mit je {Math.ceil(fields.length / 2)} Feldern
        </Button>
        <Button
          variant="outlined"
          onClick={() => change([...displays, { displayKey: nextKey(), displayName: `Anzeige ${nextKey()}`, locations: [] }])}
        >
          + Anzeige
        </Button>
      </Stack>

      {displays.map((display, index) => (
        <Box key={index} sx={box}>
          <Stack direction="row" gap={2} alignItems="center" flexWrap="wrap">
            <TextField
              label="Nummer"
              size="small"
              sx={{ width: '110px' }}
              value={display.displayKey}
              onChange={(e) => update(index, { displayKey: e.target.value.trim() })}
            />
            <TextField
              label="Name"
              size="small"
              sx={{ flex: 1, minWidth: '200px' }}
              value={display.displayName}
              onChange={(e) => update(index, { displayName: e.target.value })}
            />
            <IconButton aria-label={`Anzeige ${display.displayKey} löschen`} onClick={() => change(displays.filter((_, i) => i !== index))}>
              <DeleteIcon />
            </IconButton>
          </Stack>
          <Stack direction="row" flexWrap="wrap" sx={{ marginTop: '6px' }}>
            {fields.map((field) => (
              <FormControlLabel
                key={field}
                label={field}
                control={
                  <Checkbox checked={display.locations.includes(field)} onChange={(e) => toggleField(index, field, e.target.checked)} />
                }
              />
            ))}
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {display.locations.length} {display.locations.length === 1 ? 'Feld' : 'Felder'} · Adresse für den Beamer-Rechner:{' '}
            <a href={`/display/${display.displayKey}`} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
              {window.location.origin}/display/{display.displayKey}
            </a>
            {dirty && ' (erst nach dem Speichern gültig)'}
          </Typography>
        </Box>
      ))}

      {displays.length === 0 && (
        <Typography sx={{ marginBottom: '10px' }}>
          Noch keine Anzeige eingerichtet.{' '}
          <a href="/display" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
            {window.location.origin}/display
          </a>{' '}
          zeigt alle Felder.
        </Typography>
      )}

      {displays.length > 0 && unassigned.length > 0 && (
        <Typography color="warning.main" sx={{ marginBottom: '6px' }}>
          Auf keiner Anzeige: {unassigned.join(', ')}
        </Typography>
      )}
      {twice.length > 0 && (
        <Typography color="text.secondary" sx={{ marginBottom: '6px' }}>
          Auf mehreren Anzeigen: {twice.join(', ')}
        </Typography>
      )}

      <Typography variant="h6" sx={{ marginTop: '20px' }}>
        Was wird gezeigt
      </Typography>
      <Typography sx={{ marginBottom: '10px' }} color="text.secondary">
        Pro Wertungsregel dieses Wettkampfs: welcher Screen auf den Anzeigen erscheint.
      </Typography>
      {screens.map((setting) => (
        <Box key={setting.judgingRuleId} sx={box}>
          <Stack direction="row" gap={2} alignItems="center" flexWrap="wrap">
            <Box sx={{ flex: 1, minWidth: '240px' }}>
              <Typography sx={{ fontWeight: 700 }}>{setting.judgingRuleDescription}</Typography>
              <Typography variant="body2" color="text.secondary">
                {setting.options.find((o) => o.key === setting.screen)?.description}
              </Typography>
            </Box>
            <FormControl size="small" sx={{ minWidth: '240px' }}>
              <InputLabel id={`screen-${setting.judgingRuleId}`}>Screen</InputLabel>
              <Select
                labelId={`screen-${setting.judgingRuleId}`}
                label="Screen"
                value={setting.screen}
                onChange={(e) => changeScreen(setting.judgingRuleId, e.target.value as LiveScreen)}
              >
                {setting.options.map((option) => (
                  <MenuItem key={option.key} value={option.key}>
                    {option.label}
                    {option.key === setting.defaultScreen ? ' (Standard)' : ''}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
        </Box>
      ))}

      <Button variant="contained" color={dirty ? 'warning' : 'primary'} onClick={save} disabled={!tournamentId} sx={{ marginBottom: '30px' }}>
        Speichern
      </Button>
    </Container>
  )
}
