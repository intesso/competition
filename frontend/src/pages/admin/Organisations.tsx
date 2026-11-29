import { Box, Button, Container, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { Organisation, OrganisationKind, Tournament } from '../../contexts/ApiContextInterface'
import { parseError } from '../../lib/common'

const KINDS: Record<OrganisationKind, string> = { club: 'Verein', federation: 'Verband', other: 'Andere' }

// Organisations (clubs, federations and other organisers), and who is the organiser and the host of a tournament.
// The organiser owns the tournament, its rules and its records; the host carries it out, typically a club.
export function Organisations () {
  const { listOrganisations, addOrganisation, listTournaments, setTournamentOrganisations } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [organisations, setOrganisations] = useState([] as Organisation[])
  const [tournaments, setTournaments] = useState([] as Tournament[])
  const [name, setName] = useState('')
  const [kind, setKind] = useState('federation' as OrganisationKind)

  async function load () {
    try {
      const [o, t] = await Promise.all([listOrganisations(), listTournaments()])
      setOrganisations(o)
      setTournaments(t)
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
        <Typography variant="h5">Veranstalter und Host pro Wettkampf</Typography>
        <Typography variant="body2" color="text.secondary">
          Dem Veranstalter gehören der Wettkampf, sein Regelwerk und seine Rekorde. Der Host richtet den Wettkampf vor Ort aus, typischerweise ein Verein.
        </Typography>
        <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" sx={{ mt: 1 }}>
          <TableHead>
            <TableRow>
              <TableCell>Wettkampf</TableCell>
              <TableCell>Veranstalter</TableCell>
              <TableCell>Host</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {tournaments.map((t) => (
              <TableRow key={t.id}>
                <TableCell>{t.tournamentName}</TableCell>
                <TableCell>{select(t, 'organiserId', 'Veranstalter')}</TableCell>
                <TableCell>{select(t, 'hostId', 'Host')}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </Box>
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
