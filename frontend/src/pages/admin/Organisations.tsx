import { Box, Button, Container, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { Organisation, OrganisationKind, Ruleset, Tournament } from '../../contexts/ApiContextInterface'
import { parseError } from '../../lib/common'

const KINDS: Record<OrganisationKind, string> = { club: 'Verein', federation: 'Verband', other: 'Andere' }

// Organisations (clubs, federations and other organisers), who is the organiser and the host of a tournament, and
// the version of the ruleset it is judged by.
// The organiser owns the tournament, its rules and its records; the host carries it out, typically a club.
export function Organisations () {
  const { listOrganisations, addOrganisation, listTournaments, setTournamentOrganisations, listRulesets, updateRuleset, setTournamentRuleset } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [organisations, setOrganisations] = useState([] as Organisation[])
  const [tournaments, setTournaments] = useState([] as Tournament[])
  const [rulesets, setRulesets] = useState([] as Ruleset[])
  const [name, setName] = useState('')
  const [kind, setKind] = useState('federation' as OrganisationKind)

  async function load () {
    try {
      const [o, t, r] = await Promise.all([listOrganisations(), listTournaments(), listRulesets()])
      setOrganisations(o)
      setTournaments(t)
      setRulesets(r)
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }
  useEffect(() => {
    load()
  }, [])

  async function add () {
    try {
      await addOrganisation(name.trim(), kind)
      setName('')
      enqueueSnackbar('Organisation hinzugefügt', { variant: 'success' })
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  async function setRole (tournament: Tournament, role: 'organiserId' | 'hostId', id: string) {
    if (!tournament.id) return
    try {
      await setTournamentOrganisations(tournament.id, { [role]: id || null })
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  async function setRuleset (tournament: Tournament, rulesetId: string) {
    if (!tournament.id || !rulesetId) return
    try {
      await setTournamentRuleset(tournament.id, rulesetId)
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  async function saveRuleset (ruleset: Ruleset) {
    try {
      await updateRuleset(ruleset.id, { rulesetName: ruleset.rulesetName, rulesetVersion: ruleset.rulesetVersion, organiserId: ruleset.organiserId })
      enqueueSnackbar('Regelwerk gespeichert', { variant: 'success' })
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  async function makeCurrent (ruleset: Ruleset) {
    try {
      await updateRuleset(ruleset.id, { current: true })
      enqueueSnackbar(`Neue Wettkämpfe werden nach ${ruleset.rulesetName} ${ruleset.rulesetVersion} gewertet`, { variant: 'success' })
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  function changeRuleset (id: string, values: Partial<Ruleset>) {
    setRulesets(rulesets.map((r) => (r.id === id ? { ...r, ...values } : r)))
  }

  const rulesetTitle = (r: Ruleset) => `${r.rulesetName} · ${r.rulesetVersion}`

  function select (tournament: Tournament, role: 'organiserId' | 'hostId', label: string) {
    return (
      <TextField select size="small" label={label} sx={{ minWidth: 220 }} value={tournament[role] ?? ''} onChange={(e) => setRole(tournament, role, e.target.value)}>
        <MenuItem value="">nicht festgelegt</MenuItem>
        {organisations.map((o) => (
          <MenuItem key={o.id} value={o.id}>
            {o.organisationName}
          </MenuItem>
        ))}
      </TextField>
    )
  }

  return (
    <Container>
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Organisationen
      </Typography>

      <Box sx={{ mt: 4 }}>
        <Typography variant="h5">Veranstalter, Host und Regelwerk pro Wettkampf</Typography>
        <Typography variant="body2" color="text.secondary">
          Dem Veranstalter gehören der Wettkampf, sein Regelwerk und seine Rekorde. Der Host richtet den Wettkampf vor Ort aus, typischerweise ein Verein. Das
          Regelwerk lässt sich nur ändern, solange der Wettkampf keine Aufführungen hat.
        </Typography>
        <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" sx={{ mt: 1 }}>
          <TableHead>
            <TableRow>
              <TableCell>Wettkampf</TableCell>
              <TableCell>Veranstalter</TableCell>
              <TableCell>Host</TableCell>
              <TableCell>Regelwerk</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {tournaments.map((t) => (
              <TableRow key={t.id}>
                <TableCell>{t.tournamentName}</TableCell>
                <TableCell>{select(t, 'organiserId', 'Veranstalter')}</TableCell>
                <TableCell>{select(t, 'hostId', 'Host')}</TableCell>
                <TableCell>
                  <TextField select size="small" label="Regelwerk" sx={{ minWidth: 200 }} value={t.rulesetId ?? ''} onChange={(e) => setRuleset(t, e.target.value)}>
                    {rulesets.map((r) => (
                      <MenuItem key={r.id} value={r.id}>
                        {rulesetTitle(r)}
                      </MenuItem>
                    ))}
                  </TextField>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </Box>
      </Box>

      <Box sx={{ mt: 5 }}>
        <Typography variant="h5">Regelwerke</Typography>
        <Typography variant="body2" color="text.secondary">
          Ein Regelwerk hat Versionen (z. B. pro Saison). Neue Wettkämpfe werden nach dem aktuellen Regelwerk gewertet, bestehende bleiben bei ihrem. Eine neue
          Version entsteht auf dem Server mit «npm run ruleset:new-version» und wird damit aktuell; ein eingelesenes Wettkampf-Paket ändert das aktuelle
          Regelwerk nicht.
        </Typography>
        {rulesets.map((r) => (
          <Stack key={r.id} direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 2 }}>
            <TextField size="small" label="Name" value={r.rulesetName} onChange={(e) => changeRuleset(r.id, { rulesetName: e.target.value })} />
            <TextField size="small" label="Version" sx={{ width: 140 }} value={r.rulesetVersion} onChange={(e) => changeRuleset(r.id, { rulesetVersion: e.target.value })} />
            <TextField select size="small" label="Veranstalter" sx={{ minWidth: 220 }} value={r.organiserId ?? ''} onChange={(e) => changeRuleset(r.id, { organiserId: e.target.value || null })}>
              <MenuItem value="">nicht festgelegt</MenuItem>
              {organisations.map((o) => (
                <MenuItem key={o.id} value={o.id}>
                  {o.organisationName}
                </MenuItem>
              ))}
            </TextField>
            <Button variant="outlined" onClick={() => saveRuleset(r)}>
              Speichern
            </Button>
            {r.current
              ? <Typography variant="body2">aktuell</Typography>
              : (
              <Button onClick={() => makeCurrent(r)}>
                Als aktuell setzen
              </Button>
                )}
          </Stack>
        ))}
      </Box>

      <Box sx={{ mt: 5 }}>
        <Typography variant="h5">Organisation hinzufügen</Typography>
        <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 1 }}>
          <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField select size="small" label="Art" sx={{ minWidth: 160 }} value={kind} onChange={(e) => setKind(e.target.value as OrganisationKind)}>
            {(Object.keys(KINDS) as OrganisationKind[]).map((k) => (
              <MenuItem key={k} value={k}>
                {KINDS[k]}
              </MenuItem>
            ))}
          </TextField>
          <Button variant="contained" disabled={!name.trim()} onClick={add}>
            Hinzufügen
          </Button>
        </Stack>
      </Box>

      <Box sx={{ mt: 5, mb: 6 }}>
        <Typography variant="h5">Alle Organisationen</Typography>
        <Table size="small" sx={{ mt: 1 }}>
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell>
              <TableCell>Art</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {organisations.map((o) => (
              <TableRow key={o.id}>
                <TableCell>{o.organisationName}</TableCell>
                <TableCell>{KINDS[o.organisationKind] ?? o.organisationKind}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Container>
  )
}
