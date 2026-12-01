import { Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Link, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import { Link as RouterLink, useParams } from 'react-router-dom'
import { EXAMPLE_EVENT_DEFINITION } from '../../../shared/registration.ts'
import { api } from './api.ts'
import type { Club, OverviewRow, PortalEvent } from './api.ts'
import { ContactEditor } from './ClubPages.tsx'
import { day, dayTime, useRun } from './util.tsx'

// ---------- clubs and who represents them ----------

export function ClubsAdmin ({ clubs, reload }: { clubs: Club[], reload: () => void }) {
  const [adding, setAdding] = useState<{ clubName: string, name: string, email: string } | null>(null)
  const run = useRun()
  async function create () {
    if (!adding) return
    const ok = await run(async () => {
      const { id } = await api.createClub({ clubName: adding.clubName })
      if (adding.email) await api.setContact(id, 'responsible', { name: adding.name, email: adding.email }, true)
    }, adding.email ? 'Verein angelegt, die Einladung ist unterwegs' : 'Verein angelegt')
    if (ok) setAdding(null)
    reload()
  }
  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 3, mb: 1 }}>
        <Typography variant="h5">Vereine</Typography>
        <Button variant="contained" onClick={() => setAdding({ clubName: '', name: '', email: '' })}>Verein anlegen</Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Die verantwortliche Person eines Vereins erhält eine Einladung per E-Mail und erfasst danach Personen, Teams, Wertungsrichter:innen und Musik selbst.
      </Typography>
      <Table size="small">
        <TableHead><TableRow><TableCell>Verein</TableCell><TableCell>Verantwortlich</TableCell><TableCell>Stellvertretung</TableCell></TableRow></TableHead>
        <TableBody>
          {clubs.map(club => (
            <TableRow key={club.id}>
              <TableCell sx={{ verticalAlign: 'top' }}><Link component={RouterLink} to={`/club/${club.id}`}>{club.clubName}</Link><Typography variant="body2" color="text.secondary">{[club.zipCode, club.city].filter(Boolean).join(' ')}</Typography></TableCell>
              <TableCell sx={{ verticalAlign: 'top' }}><ContactEditor club={club} role="responsible" canEdit reload={reload} /></TableCell>
              <TableCell sx={{ verticalAlign: 'top' }}><ContactEditor club={club} role="deputy" canEdit reload={reload} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {clubs.length === 0 && <Alert severity="info" sx={{ mt: 2 }}>Noch keine Vereine.</Alert>}
      <Dialog open={Boolean(adding)} onClose={() => setAdding(null)} fullWidth maxWidth="sm">
        <DialogTitle>Verein anlegen</DialogTitle>
        {adding && (
          <DialogContent>
            <Stack gap={2} sx={{ mt: 1 }}>
              <TextField label="Name des Vereins" value={adding.clubName} onChange={e => setAdding({ ...adding, clubName: e.target.value })} autoFocus fullWidth />
              <Typography variant="subtitle2">Verantwortliche Person (wird eingeladen)</Typography>
              <TextField label="Vorname und Name" value={adding.name} onChange={e => setAdding({ ...adding, name: e.target.value })} fullWidth />
              <TextField label="E-Mail-Adresse" type="email" value={adding.email} onChange={e => setAdding({ ...adding, email: e.target.value })} fullWidth />
            </Stack>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setAdding(null)}>Abbrechen</Button>
          <Button variant="contained" onClick={create}>Anlegen</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

// ---------- competitions ----------

interface EventForm { id: string | null, eventName: string, eventDate: string, registrationDeadline: string, musicDeadline: string, published: boolean, definition: string }

export function EventsAdmin ({ events, reload }: { events: PortalEvent[], reload: () => void }) {
  const [form, setForm] = useState<EventForm | null>(null)
  const [problem, setProblem] = useState('')
  const run = useRun()
  const edit = (event: PortalEvent | null) => {
    setProblem('')
    setForm(event
      ? { id: event.id, eventName: event.eventName, eventDate: event.eventDate, registrationDeadline: event.registrationDeadline, musicDeadline: event.musicDeadline ?? '', published: event.published, definition: JSON.stringify(event.definition, null, 2) }
      : { id: null, eventName: '', eventDate: '', registrationDeadline: '', musicDeadline: '', published: false, definition: JSON.stringify(EXAMPLE_EVENT_DEFINITION, null, 2) })
  }
  async function save () {
    if (!form) return
    let definition: unknown
    try {
      definition = JSON.parse(form.definition)
    } catch {
      setProblem('Die Ausschreibung ist kein gültiges JSON.')
      return
    }
    setProblem('')
    const { id, definition: _, ...values } = form
    if (await run(() => api.saveEvent(id, { ...values, musicDeadline: values.musicDeadline || null, definition }), 'Gespeichert')) {
      setForm(null)
      reload()
    }
  }
  const field = (key: 'eventName' | 'eventDate' | 'registrationDeadline' | 'musicDeadline', label: string, date = false) => form && (
    <TextField label={label} type={date ? 'date' : 'text'} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} fullWidth slotProps={date ? { inputLabel: { shrink: true } } : undefined} />
  )
  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 3, mb: 2 }}>
        <Typography variant="h5">Wettkämpfe</Typography>
        <Button variant="contained" onClick={() => edit(null)}>Wettkampf anlegen</Button>
      </Stack>
      <Table size="small">
        <TableHead><TableRow><TableCell>Wettkampf</TableCell><TableCell>Datum</TableCell><TableCell>Meldeschluss</TableCell><TableCell>Musik bis</TableCell><TableCell>Stand</TableCell><TableCell /></TableRow></TableHead>
        <TableBody>
          {events.map(event => (
            <TableRow key={event.id}>
              <TableCell><Link component={RouterLink} to={`/organiser/events/${event.id}`}>{event.eventName}</Link></TableCell>
              <TableCell>{day(event.eventDate)}</TableCell><TableCell>{day(event.registrationDeadline)}</TableCell><TableCell>{day(event.musicDeadline ?? event.eventDate)}</TableCell>
              <TableCell>{event.published ? <Chip size="small" color="success" label="für Vereine offen" /> : <Chip size="small" label="Entwurf" />}</TableCell>
              <TableCell align="right"><Button size="small" onClick={() => edit(event)}>Ändern</Button></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {events.length === 0 && <Alert severity="info" sx={{ mt: 2 }}>Noch keine Wettkämpfe.</Alert>}
      <Dialog open={Boolean(form)} onClose={() => setForm(null)} fullWidth maxWidth="md">
        <DialogTitle>{form?.id ? 'Wettkampf ändern' : 'Wettkampf anlegen'}</DialogTitle>
        {form && (
          <DialogContent>
            <Stack gap={2} sx={{ mt: 1 }}>
              {field('eventName', 'Name des Wettkampfs')}
              <Stack direction="row" gap={2}>{field('eventDate', 'Datum', true)}{field('registrationDeadline', 'Meldeschluss', true)}{field('musicDeadline', 'Musik bis (leer: Wettkampftag)', true)}</Stack>
              <TextField label="Ausschreibung: Altersklassen, Disziplinen, Einsätze der Wertungsrichter:innen" value={form.definition} onChange={e => setForm({ ...form, definition: e.target.value })} multiline minRows={12} fullWidth slotProps={{ htmlInput: { style: { fontFamily: 'monospace', fontSize: 13 }, spellCheck: false } }}
                helperText="ageClasses: von der jüngsten zur ältesten, maxAge ist das Alter, das im Wettkampfjahr höchstens erreicht wird (null: keine Grenze). disciplines: Teamgrösse, ob nach Altersklasse (ageClasses) und was ein Team zeigt (parts, mit music: true, wenn es dafür Musik mitbringt)." />
              {problem && <Alert severity="error">{problem}</Alert>}
              <FormControlLabel control={<Checkbox checked={form.published} onChange={e => setForm({ ...form, published: e.target.checked })} />} label="Für die Vereine offen (sie sehen den Wettkampf und können sich anmelden)" />
            </Stack>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setForm(null)}>Abbrechen</Button>
          <Button variant="contained" onClick={save}>Speichern</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

// ---------- all registrations of a competition ----------

export function EventOverview () {
  const { eventId = '' } = useParams()
  const [overview, setOverview] = useState<{ event: PortalEvent, rows: OverviewRow[] } | null>(null)
  const run = useRun()
  useEffect(() => { run(async () => setOverview(await api.overview(eventId))) }, [eventId])
  if (!overview) return null
  const { event, rows } = overview
  const disciplines = event.definition.disciplines
  const sum = (pick: (row: OverviewRow) => number) => rows.reduce((total, row) => total + pick(row), 0)
  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start" flexWrap="wrap" gap={2} sx={{ mt: 3, mb: 2 }}>
        <Box>
          <Typography variant="h5">{event.eventName}</Typography>
          <Typography color="text.secondary">Wettkampf am {day(event.eventDate)} · Meldeschluss {day(event.registrationDeadline)} · Musik bis {day(event.musicDeadline ?? event.eventDate)}</Typography>
        </Box>
        <Stack direction="row" gap={1} flexWrap="wrap">
          <Button variant="contained" href={api.exportUrl(event.id, true)}>Meldungen mit Musik (zip)</Button>
          <Button variant="outlined" href={api.exportUrl(event.id, false)}>Nur Meldungen (json)</Button>
        </Stack>
      </Stack>
      {rows.length === 0 && <Alert severity="info">Noch hat kein Verein etwas gemeldet.</Alert>}
      {rows.length > 0 && (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Verein</TableCell><TableCell>Verantwortlich</TableCell><TableCell align="right">Teilnehmende</TableCell>
              {disciplines.map(d => <TableCell key={d.key} align="right">{d.name}</TableCell>)}
              <TableCell align="right">Wertungsrichter:innen</TableCell><TableCell align="right">Musik</TableCell><TableCell>Stand</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(row => (
              <TableRow key={row.clubId} hover>
                <TableCell><Link component={RouterLink} to={`/club/${row.clubId}/event/${event.id}`}>{row.clubName}</Link></TableCell>
                <TableCell>{row.responsible ? <>{row.responsible.name}<Typography variant="body2" color="text.secondary">{row.responsible.email}</Typography></> : '–'}</TableCell>
                <TableCell align="right">{row.participants}</TableCell>
                {disciplines.map(d => <TableCell key={d.key} align="right">{row.teams[d.key] ?? 0}</TableCell>)}
                <TableCell align="right">{row.judges}</TableCell>
                <TableCell align="right">{row.musicUploaded} / {row.musicNeeded}</TableCell>
                <TableCell>
                  {row.submittedAt ? <Chip size="small" color="success" label={`eingereicht ${dayTime(row.submittedAt)}`} /> : <Chip size="small" color="warning" label="nicht eingereicht" />}
                  {row.problems > 0 && <Chip size="small" color="error" label={`${row.problems} offen`} sx={{ ml: 0.5 }} />}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell><strong>Total</strong></TableCell><TableCell />
              <TableCell align="right"><strong>{sum(r => r.participants)}</strong></TableCell>
              {disciplines.map(d => <TableCell key={d.key} align="right"><strong>{sum(r => r.teams[d.key] ?? 0)}</strong></TableCell>)}
              <TableCell align="right"><strong>{sum(r => r.judges)}</strong></TableCell>
              <TableCell align="right"><strong>{sum(r => r.musicUploaded)} / {sum(r => r.musicNeeded)}</strong></TableCell>
              <TableCell>{rows.filter(r => r.submittedAt).length} von {rows.length} eingereicht</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      )}
    </>
  )
}
