import { Alert, AppBar, Box, Button, Container, Link, MenuItem, Paper, Stack, Tab, Tabs, TextField, Toolbar, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import { Link as RouterLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from './api.ts'
import type { Club, PortalEvent, Viewer } from './api.ts'
import { ClubPage, PersonsPage } from './ClubPages.tsx'
import { ClubsAdmin, EventOverview, EventsAdmin } from './Organiser.tsx'
import { RegistrationPage } from './Registration.tsx'
import { useRun } from './util.tsx'

// ---------- login ----------

function Login ({ portalName, onLogin }: { portalName: string, onLogin: () => void }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [link, setLink] = useState<string | null>(null)
  const [opening, setOpening] = useState(window.location.hash.startsWith('#token='))
  const [problem, setProblem] = useState('')
  const navigate = useNavigate()

  // the link of the e-mail carries a token after the #: it opens the session
  useEffect(() => {
    const token = window.location.hash.startsWith('#token=') ? window.location.hash.slice(7) : ''
    if (!token) return
    window.history.replaceState(null, '', window.location.pathname)
    api.openSession(token)
      .then(() => { navigate('/', { replace: true }); onLogin() })
      .catch((error: Error) => { setProblem(error.message); setOpening(false) })
  }, [])

  async function ask (event: React.FormEvent) {
    event.preventDefault()
    setProblem('')
    try {
      const answer = await api.askForLink(email)
      setSent(true)
      setLink(answer.link ?? null)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Das hat nicht geklappt.')
    }
  }

  return (
    <Container maxWidth="sm" sx={{ mt: 8 }}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h5" gutterBottom>{portalName}</Typography>
        {opening && <Typography>Anmeldung läuft …</Typography>}
        {!opening && !sent && (
          <form onSubmit={ask}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Für Vereinsverantwortliche und ihre Stellvertretung. Sie erhalten einen Link per E-Mail, ein Passwort braucht es nicht.
            </Typography>
            <Stack gap={2}>
              <TextField label="E-Mail-Adresse" type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus required fullWidth />
              <Button type="submit" variant="contained">Link zusenden</Button>
            </Stack>
          </form>
        )}
        {!opening && sent && (
          <>
            <Alert severity="success">Ist diese Adresse bei einem Verein eingetragen, ist ein Link unterwegs. Er ist 30 Minuten gültig.</Alert>
            {link && <Alert severity="info" sx={{ mt: 2 }}>Dieses Portal läuft im Probebetrieb und verschickt keine E-Mails: <Link href={link}>hier anmelden</Link></Alert>}
            <Button sx={{ mt: 2 }} onClick={() => { setSent(false); setLink(null) }}>Andere Adresse</Button>
          </>
        )}
        {problem && <Alert severity="error" sx={{ mt: 2 }}>{problem}</Alert>}
      </Paper>
    </Container>
  )
}

// ---------- the pages of one club ----------

function ClubArea ({ viewer, clubs, events, reload }: { viewer: Viewer, clubs: Club[], events: PortalEvent[], reload: () => void }) {
  const { clubId = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const club = clubs.find(c => c.id === clubId)
  if (!club) return <Alert severity="warning" sx={{ mt: 3 }}>Diesen Verein gibt es nicht, oder er gehört nicht zu Ihrem Zugang.</Alert>
  const base = `/club/${club.id}`
  const tabs = [
    { to: base, label: 'Verein' },
    { to: `${base}/persons`, label: 'Personen' },
    ...events.filter(e => e.published || viewer.organiser).map(e => ({ to: `${base}/event/${e.id}`, label: `Anmeldung ${e.eventName}` }))
  ]
  const current = tabs.find(t => t.to === location.pathname)?.to ?? false
  return (
    <>
      <Stack direction="row" gap={2} alignItems="center" flexWrap="wrap" sx={{ mt: 3 }}>
        {clubs.length > 1
          ? (
            <TextField select size="small" label="Verein" value={club.id} onChange={e => navigate(`/club/${e.target.value}`)} sx={{ minWidth: 260 }}>
              {clubs.map(c => <MenuItem key={c.id} value={c.id}>{c.clubName}</MenuItem>)}
            </TextField>
            )
          : <Typography variant="h5">{club.clubName}</Typography>}
      </Stack>
      <Tabs value={current} variant="scrollable" sx={{ borderBottom: 1, borderColor: 'divider', mt: 1, mb: 3 }}>
        {tabs.map(t => <Tab key={t.to} value={t.to} label={t.label} component={RouterLink} to={t.to} />)}
      </Tabs>
      <Routes>
        <Route index element={<ClubPage viewer={viewer} club={club} reload={reload} />} />
        <Route path="persons" element={<PersonsPage clubId={club.id} />} />
        <Route path="event/:eventId" element={<RegistrationPage clubId={club.id} />} />
      </Routes>
    </>
  )
}

// ---------- the frame ----------

export function App () {
  const [state, setState] = useState<{ viewer: Viewer | null, portalName: string } | null>(null)
  const [clubs, setClubs] = useState<Club[]>([])
  const [events, setEvents] = useState<PortalEvent[]>([])
  const run = useRun()
  const location = useLocation()
  const navigate = useNavigate()

  async function load () {
    const me = await api.me()
    document.title = me.portalName
    if (me.viewer) {
      setClubs(await api.clubs())
      setEvents(await api.events())
    }
    setState(me)
  }
  useEffect(() => { run(load) }, [])

  if (!state) return null
  const { viewer, portalName } = state
  if (!viewer) return <Login portalName={portalName} onLogin={() => run(load)} />

  const home = viewer.organiser ? '/organiser/events' : clubs.length ? `/club/${clubs[0].id}` : '/none'
  return (
    <>
      <AppBar position="static">
        <Toolbar sx={{ gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>{portalName}</Typography>
          {viewer.organiser && (
            <>
              <Button color="inherit" component={RouterLink} to="/organiser/events" sx={{ fontWeight: location.pathname.startsWith('/organiser/events') ? 700 : 400 }}>Wettkämpfe</Button>
              <Button color="inherit" component={RouterLink} to="/organiser/clubs" sx={{ fontWeight: location.pathname.startsWith('/organiser/clubs') ? 700 : 400 }}>Vereine</Button>
            </>
          )}
          <Typography variant="body2">{viewer.name || viewer.email}</Typography>
          <Button color="inherit" onClick={() => run(async () => { await api.logout(); navigate('/'); setState({ viewer: null, portalName }) })}>Abmelden</Button>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ pb: 8 }}>
        <Routes>
          <Route path="/" element={<Navigate to={home} replace />} />
          <Route path="/login" element={<Navigate to={home} replace />} />
          <Route path="/none" element={<Alert severity="info" sx={{ mt: 3 }}>Ihre Adresse ist bei keinem Verein als Kontakt eingetragen. Bitte wenden Sie sich an den Veranstalter.</Alert>} />
          <Route path="/club/:clubId/*" element={<ClubArea viewer={viewer} clubs={clubs} events={events} reload={() => run(load)} />} />
          {viewer.organiser && <Route path="/organiser/clubs" element={<ClubsAdmin clubs={clubs} reload={() => run(load)} />} />}
          {viewer.organiser && <Route path="/organiser/events" element={<EventsAdmin events={events} reload={() => run(load)} />} />}
          {viewer.organiser && <Route path="/organiser/events/:eventId" element={<EventOverview />} />}
          <Route path="*" element={<Box sx={{ mt: 3 }}><Alert severity="warning">Diese Seite gibt es nicht.</Alert></Box>} />
        </Routes>
      </Container>
    </>
  )
}
