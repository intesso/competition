import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import EditIcon from '@mui/icons-material/EditOutlined'
import { useEffect, useState } from 'react'
import { api } from './api.ts'
import type { Club, ContactRole, Person, Viewer } from './api.ts'
import { COUNTRIES, day, dayTime, GENDERS, useRun } from './util.tsx'

// ---------- the club: address, responsible person, deputy ----------

export function ContactEditor ({ club, role, canEdit, reload }: { club: Club, role: ContactRole, canEdit: boolean, reload: () => void }) {
  const contact = club[role]
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [link, setLink] = useState<string | null>(null)
  const run = useRun()
  const title = role === 'responsible' ? 'Verantwortliche Person' : 'Stellvertretung'

  function start () {
    setName(contact?.name ?? '')
    setEmail(contact?.email ?? '')
    setLink(null)
    setOpen(true)
  }
  async function save (invite: boolean) {
    const ok = await run(async () => {
      const answer = await api.setContact(club.id, role, { name, email }, invite)
      setLink(answer.link ?? null)
      if (!answer.link) setOpen(false)
    }, invite ? 'Gespeichert, die Einladung ist unterwegs' : 'Gespeichert')
    if (ok) reload()
  }

  return (
    <Box>
      <Typography variant="subtitle2">{title}</Typography>
      {contact
        ? <Typography>{contact.name} · {contact.email} <Typography component="span" variant="body2" color="text.secondary">({contact.lastLoginAt ? `zuletzt angemeldet ${dayTime(contact.lastLoginAt)}` : 'noch nie angemeldet'})</Typography></Typography>
        : <Typography color="text.secondary">nicht eingetragen</Typography>}
      {canEdit && (
        <Stack direction="row" gap={1} sx={{ mt: 0.5 }}>
          <Button size="small" onClick={start}>{contact ? 'Ändern' : 'Eintragen'}</Button>
          {contact && role === 'deputy' && <Button size="small" color="warning" onClick={async () => { if (window.confirm(`${contact.name} als Stellvertretung entfernen? Der Zugang erlischt sofort.`) && await run(() => api.removeContact(club.id, role), 'Entfernt')) reload() }}>Entfernen</Button>}
        </Stack>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Diese Person meldet sich mit ihrer E-Mail-Adresse an und kann die Daten des Vereins sehen und ändern.
          </Typography>
          <Stack gap={2}>
            <TextField label="Vorname und Name" value={name} onChange={e => setName(e.target.value)} fullWidth />
            <TextField label="E-Mail-Adresse" type="email" value={email} onChange={e => setEmail(e.target.value)} fullWidth />
            {link && <Alert severity="info">Probebetrieb, es wird keine E-Mail verschickt. Link zur Anmeldung: {link}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Schliessen</Button>
          <Button onClick={() => save(false)}>Speichern</Button>
          <Button variant="contained" onClick={() => save(true)}>Speichern und einladen</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

export function ClubPage ({ viewer, club, reload }: { viewer: Viewer, club: Club, reload: () => void }) {
  const [values, setValues] = useState({ clubName: club.clubName, street: club.street ?? '', zipCode: club.zipCode ?? '', city: club.city ?? '' })
  const run = useRun()
  useEffect(() => setValues({ clubName: club.clubName, street: club.street ?? '', zipCode: club.zipCode ?? '', city: club.city ?? '' }), [club.id])
  const field = (key: keyof typeof values, label: string, disabled = false) => (
    <TextField label={label} value={values[key]} disabled={disabled} onChange={e => setValues({ ...values, [key]: e.target.value })} fullWidth />
  )
  return (
    <Stack gap={3}>
      <Paper sx={{ p: 3 }}>
        <Typography variant="h6" gutterBottom>Adresse des Vereins</Typography>
        <Stack gap={2} sx={{ maxWidth: 520 }}>
          {field('clubName', 'Name des Vereins', !viewer.organiser)}
          {field('street', 'Strasse und Nummer')}
          <Stack direction="row" gap={2}>
            <Box sx={{ width: 140 }}>{field('zipCode', 'PLZ')}</Box>
            {field('city', 'Ort')}
          </Stack>
          <Box><Button variant="contained" onClick={async () => { if (await run(() => api.saveClub(club.id, values), 'Gespeichert')) reload() }}>Speichern</Button></Box>
        </Stack>
      </Paper>
      <Paper sx={{ p: 3 }}>
        <Typography variant="h6" gutterBottom>Wer den Verein im Portal vertritt</Typography>
        <Stack gap={2}>
          <ContactEditor club={club} role="responsible" canEdit={viewer.organiser} reload={reload} />
          <ContactEditor club={club} role="deputy" canEdit reload={reload} />
          {!viewer.organiser && <Typography variant="body2" color="text.secondary">Die verantwortliche Person ändert der Veranstalter.</Typography>}
        </Stack>
      </Paper>
    </Stack>
  )
}

// ---------- the persons of the club: athletes and judges ----------

const EMPTY = { firstName: '', lastName: '', gender: '', birthDate: '', nationality: 'CH', licenceNumber: '', email: '' }

export function PersonsPage ({ clubId }: { clubId: string }) {
  const [persons, setPersons] = useState<Person[] | null>(null)
  const [editing, setEditing] = useState<{ id: string | null, values: typeof EMPTY } | null>(null)
  const run = useRun()
  const load = () => run(async () => setPersons(await api.persons(clubId)))
  useEffect(() => { load() }, [clubId])

  async function save (another: boolean) {
    if (!editing) return
    if (await run(() => api.savePerson(clubId, editing.id, editing.values), 'Gespeichert')) {
      setEditing(another ? { id: null, values: { ...EMPTY, nationality: editing.values.nationality } } : null)
      load()
    }
  }
  const field = (key: keyof typeof EMPTY, label: string, props: object = {}) => editing && (
    <TextField label={label} value={editing.values[key]} onChange={e => setEditing({ ...editing, values: { ...editing.values, [key]: e.target.value } })} fullWidth {...props} />
  )

  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
        <Typography variant="body2" color="text.secondary">
          Alle, die für den Verein starten oder werten. Einmal erfasst, stehen sie bei jeder Anmeldung zur Auswahl.
        </Typography>
        <Button variant="contained" onClick={() => setEditing({ id: null, values: EMPTY })}>Person erfassen</Button>
      </Stack>
      {persons && persons.length === 0 && <Alert severity="info">Noch keine Personen erfasst.</Alert>}
      {persons && persons.length > 0 && (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell><TableCell>Vorname</TableCell><TableCell>Geburtsdatum</TableCell><TableCell>Geschlecht</TableCell><TableCell>Nationalität</TableCell><TableCell>Lizenz-Nr.</TableCell><TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {persons.map(p => (
              <TableRow key={p.id} hover>
                <TableCell>{p.lastName}</TableCell><TableCell>{p.firstName}</TableCell><TableCell>{day(p.birthDate)}</TableCell>
                <TableCell>{p.gender ? GENDERS[p.gender] : ''}</TableCell><TableCell>{p.nationality}</TableCell><TableCell>{p.licenceNumber}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  <IconButton size="small" aria-label={`${p.firstName} ${p.lastName} ändern`} onClick={() => setEditing({ id: p.id, values: { firstName: p.firstName, lastName: p.lastName, gender: p.gender ?? '', birthDate: p.birthDate, nationality: p.nationality, licenceNumber: p.licenceNumber ?? '', email: p.email ?? '' } })}><EditIcon fontSize="small" /></IconButton>
                  <IconButton size="small" aria-label={`${p.firstName} ${p.lastName} entfernen`} onClick={async () => { if (window.confirm(`${p.firstName} ${p.lastName} entfernen?`) && await run(() => api.removePerson(clubId, p.id), 'Entfernt')) load() }}><DeleteIcon fontSize="small" /></IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} fullWidth maxWidth="sm">
        <DialogTitle>{editing?.id ? 'Person ändern' : 'Person erfassen'}</DialogTitle>
        <DialogContent>
          <Stack gap={2} sx={{ mt: 1 }}>
            <Stack direction="row" gap={2}>{field('firstName', 'Vorname', { autoFocus: true })}{field('lastName', 'Name')}</Stack>
            <Stack direction="row" gap={2}>
              {field('birthDate', 'Geburtsdatum', { type: 'date', slotProps: { inputLabel: { shrink: true } } })}
              {field('gender', 'Geschlecht', { select: true, children: [<MenuItem key="" value="">keine Angabe</MenuItem>, ...Object.entries(GENDERS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)] })}
            </Stack>
            {field('nationality', 'Nationalität', { select: true, children: COUNTRIES.map(c => <MenuItem key={c.code} value={c.code}>{c.name} ({c.code})</MenuItem>) })}
            <Stack direction="row" gap={2}>{field('licenceNumber', 'Lizenz-Nr. (falls vorhanden)')}{field('email', 'E-Mail (freiwillig)', { type: 'email' })}</Stack>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>Abbrechen</Button>
          {!editing?.id && <Button onClick={() => save(true)}>Speichern und nächste</Button>}
          <Button variant="contained" onClick={() => save(false)}>Speichern</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
