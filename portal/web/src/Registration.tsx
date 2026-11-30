import { Alert, Autocomplete, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormGroup, IconButton, Link, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import EditIcon from '@mui/icons-material/EditOutlined'
import { useEffect, useState } from 'react'
import { Link as RouterLink, useParams } from 'react-router-dom'
import { birthYears, musicParts, youngestAgeClass } from '../../../shared/registration.ts'
import type { Discipline, DisciplinePart, EventDefinition, TeamProblem } from '../../../shared/registration.ts'
import { api } from './api.ts'
import type { Judge, Person, Registration, Team } from './api.ts'
import { day, dayTime, size, useRun } from './util.tsx'

const personName = (p: Person | undefined) => (p ? `${p.firstName} ${p.lastName}` : '?')
const withYear = (p: Person) => `${p.firstName} ${p.lastName} (${p.birthDate.slice(0, 4)})`

// "u15 (Jahrgang 2012 bis 2014)"
function ageClassLabel (definition: EventDefinition, eventDate: string, name: string) {
  const years = birthYears(definition.ageClasses, eventDate, name)
  if (!years) return name
  if (years.from !== null && years.to !== null) return `${name} (Jahrgang ${years.from} bis ${years.to})`
  if (years.from !== null) return `${name} (Jahrgang ${years.from} und jünger)`
  if (years.to !== null) return `${name} (Jahrgang ${years.to} und älter)`
  return name
}

function disciplineHint (d: Discipline) {
  const members = d.minMembers === d.maxMembers ? `${d.minMembers} Mitglieder` : `${d.minMembers} bis ${d.maxMembers} Mitglieder`
  const music = musicParts(d)
  return [members, d.ageClasses ? 'nach Altersklasse' : 'ohne Altersklasse', music.length ? `Musik für ${music.map(p => p.name).join(', ')}` : 'ohne Musik'].join(' · ')
}

// what is wrong with a team, for the people of the club
function problemText (problem: TeamProblem, discipline: Discipline | undefined, team: Team, registration: Registration): string {
  const name = discipline?.name ?? team.discipline
  switch (problem.code) {
    case 'noName': return 'Das Team hat keinen Namen.'
    case 'duplicateMember': return 'Eine Person ist doppelt im Team.'
    case 'tooFewMembers': return `${name} braucht mindestens ${discipline?.minMembers} Mitglieder, das Team hat ${team.memberIds.length}.`
    case 'tooManyMembers': return `${name} erlaubt höchstens ${discipline?.maxMembers} Mitglieder, das Team hat ${team.memberIds.length}.`
    case 'ageClassMissing': return 'Die Altersklasse fehlt.'
    case 'unknownAgeClass': return `Die Altersklasse «${team.ageClass}» gibt es an diesem Wettkampf nicht.`
    case 'noAgeClasses': return `${name} hat keine Altersklassen.`
    case 'unknownDiscipline': return `Die Disziplin «${team.discipline}» gibt es an diesem Wettkampf nicht.`
    case 'tooOld': {
      const dates = team.memberIds.map(id => registration.persons.find(p => p.id === id)?.birthDate).filter((d): d is string => Boolean(d))
      const youngest = youngestAgeClass(registration.event.definition.ageClasses, registration.event.eventDate, dates)
      return `Das älteste Mitglied ist zu alt für ${team.ageClass}: Das Team startet in ${youngest?.name ?? 'einer älteren Klasse'} oder älter.`
    }
  }
}

// ---------- a team ----------

function TeamDialog ({ registration, discipline, team, onClose, onSaved }: { registration: Registration, discipline: Discipline, team: Team | null, onClose: () => void, onSaved: () => void }) {
  const { event, persons, club } = registration
  const [teamName, setTeamName] = useState(team?.teamName ?? '')
  const [members, setMembers] = useState<Person[]>(team ? team.memberIds.map(id => persons.find(p => p.id === id)).filter((p): p is Person => Boolean(p)) : [])
  const [ageClass, setAgeClass] = useState(team?.ageClass ?? '')
  // the class follows the members until somebody chooses one
  const [chosen, setChosen] = useState(Boolean(team?.ageClass))
  const run = useRun()
  const youngest = discipline.ageClasses ? youngestAgeClass(event.definition.ageClasses, event.eventDate, members.map(m => m.birthDate)) : null
  const shown = discipline.ageClasses ? (chosen ? ageClass : youngest?.name ?? '') : ''
  const tooYoung = Boolean(youngest && shown && event.definition.ageClasses.findIndex(c => c.name === shown) < event.definition.ageClasses.indexOf(youngest))

  async function save () {
    const values = { discipline: discipline.key, teamName, ageClass: shown || null, memberIds: members.map(m => m.id) }
    if (await run(() => api.saveTeam(club.id, event.id, team?.id ?? null, values), 'Team gespeichert')) onSaved()
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{team ? 'Team ändern' : `Team für ${discipline.name}`}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{disciplineHint(discipline)}</Typography>
        <Stack gap={2}>
          <TextField label="Name des Teams" value={teamName} onChange={e => setTeamName(e.target.value)} autoFocus fullWidth />
          <Autocomplete
            multiple
            disableCloseOnSelect
            options={persons}
            value={members}
            onChange={(_, value) => setMembers(value)}
            getOptionLabel={withYear}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={params => <TextField {...params} label={`Mitglieder (${members.length})`} />}
          />
          {discipline.ageClasses && (
            <TextField select label="Altersklasse" value={shown} onChange={(e) => { setAgeClass(e.target.value); setChosen(true) }} fullWidth
              error={tooYoung}
              helperText={youngest ? `Nach dem ältesten Mitglied: ${youngest.name}. Ein Team darf in einer älteren Klasse starten, nicht in einer jüngeren.` : 'Ergibt sich aus dem ältesten Mitglied.'}>
              {event.definition.ageClasses.map(c => <MenuItem key={c.name} value={c.name}>{ageClassLabel(event.definition, event.eventDate, c.name)}</MenuItem>)}
            </TextField>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" onClick={save}>Speichern</Button>
      </DialogActions>
    </Dialog>
  )
}

// the music of a team: one file per part of the discipline that brings music (its show, each of its freestyles)
function MusicCell ({ registration, team, parts, reload }: { registration: Registration, team: Team, parts: DisciplinePart[], reload: () => void }) {
  const { club, event } = registration
  const run = useRun()
  const [busy, setBusy] = useState('')
  async function upload (part: DisciplinePart, file: File | undefined) {
    if (!file) return
    setBusy(part.key)
    if (await run(() => api.uploadMusic(club.id, event.id, team.id, part.key, file), 'Musik hochgeladen')) reload()
    setBusy('')
  }
  return (
    <Stack gap={0.5}>
      {parts.map((part) => {
        const music = team.music.find(m => m.part === part.key)
        return (
          <Stack key={part.key} direction="row" gap={1} alignItems="center" flexWrap="wrap">
            {parts.length > 1 && <Typography variant="body2" color="text.secondary">{part.name}:</Typography>}
            {music
              ? <Link href={api.musicUrl(club.id, event.id, team.id, part.key)}>{music.fileName}</Link>
              : <Typography variant="body2" color="warning.main">fehlt noch</Typography>}
            {music && <Typography variant="caption" color="text.secondary">{size(music.bytes)}</Typography>}
            {registration.musicEditable && (
              <Button size="small" component="label" disabled={busy !== ''}>
                {busy === part.key ? 'lädt …' : music ? 'Ersetzen' : 'Hochladen'}
                <input type="file" hidden accept=".mp3,.m4a,.aac,.wav,.ogg,.flac,audio/*" onChange={(e) => { upload(part, e.target.files?.[0]); e.target.value = '' }} />
              </Button>
            )}
            {music && registration.musicEditable && (
              <IconButton size="small" aria-label={`Musik ${part.name} von ${team.teamName} entfernen`} onClick={async () => { if (window.confirm(`Musik ${part.name} von ${team.teamName} entfernen?`) && await run(() => api.removeMusic(club.id, event.id, team.id, part.key), 'Entfernt')) reload() }}><DeleteIcon fontSize="small" /></IconButton>
            )}
          </Stack>
        )
      })}
    </Stack>
  )
}

// ---------- a judge ----------

function JudgeDialog ({ registration, judge, onClose, onSaved }: { registration: Registration, judge: Judge | null, onClose: () => void, onSaved: () => void }) {
  const { event, club, persons } = registration
  const [personId, setPersonId] = useState(judge?.personId ?? '')
  const [skills, setSkills] = useState<string[]>(judge?.skills ?? [])
  const [availability, setAvailability] = useState<string>(judge?.availability ?? '')
  const [remark, setRemark] = useState(judge?.remark ?? '')
  const run = useRun()
  const free = persons.filter(p => p.id === judge?.personId || !registration.judges.some(j => j.personId === p.id))
  async function save () {
    if (!personId) return
    if (await run(() => api.saveJudge(club.id, event.id, personId, { skills, availability: availability || null, remark }), 'Gespeichert')) onSaved()
  }
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{judge ? 'Wertungsrichter:in ändern' : 'Wertungsrichter:in melden'}</DialogTitle>
      <DialogContent>
        <Stack gap={2} sx={{ mt: 1 }}>
          <TextField select label="Person" value={personId} disabled={Boolean(judge)} onChange={e => setPersonId(e.target.value)} fullWidth>
            {free.map(p => <MenuItem key={p.id} value={p.id}>{withYear(p)}</MenuItem>)}
          </TextField>
          <Box>
            <Typography variant="subtitle2">Kann eingesetzt werden für</Typography>
            <FormGroup row>
              {event.definition.judgeSkills.map(skill => (
                <FormControlLabel key={skill} label={skill} control={<Checkbox checked={skills.includes(skill)} onChange={e => setSkills(e.target.checked ? [...skills, skill] : skills.filter(s => s !== skill))} />} />
              ))}
            </FormGroup>
          </Box>
          <TextField select label="Gewünschte Einsatzdauer" value={availability} onChange={e => setAvailability(e.target.value)} fullWidth>
            <MenuItem value="">keine Angabe</MenuItem>
            <MenuItem value="half">halber Tag</MenuItem>
            <MenuItem value="full">ganzer Tag</MenuItem>
          </TextField>
          <TextField label="Bemerkung" value={remark} onChange={e => setRemark(e.target.value)} multiline minRows={2} fullWidth />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="contained" disabled={!personId} onClick={save}>Speichern</Button>
      </DialogActions>
    </Dialog>
  )
}

// ---------- the registration of a club for a competition ----------

export function RegistrationPage ({ clubId }: { clubId: string }) {
  const { eventId = '' } = useParams()
  const [registration, setRegistration] = useState<Registration | null>(null)
  const [teamDialog, setTeamDialog] = useState<{ discipline: Discipline, team: Team | null } | null>(null)
  const [judgeDialog, setJudgeDialog] = useState<{ judge: Judge | null } | null>(null)
  const run = useRun()
  const load = () => run(async () => setRegistration(await api.registration(clubId, eventId)))
  useEffect(() => { setRegistration(null); load() }, [clubId, eventId])
  if (!registration) return null

  const { event, persons, teams, judges, editable } = registration
  const person = (id: string) => persons.find(p => p.id === id)
  const inTeams = new Set(teams.flatMap(t => t.memberIds))
  const open = teams.reduce((sum, t) => sum + t.problems.length, 0) + registration.doubleStarts.length
  const missingMusic = teams.reduce((sum, t) => sum + t.musicWanted - t.music.length, 0)
  const empty = teams.length === 0 && judges.length === 0

  return (
    <Stack gap={3}>
      <Box>
        <Typography variant="h5">{event.eventName}</Typography>
        <Typography color="text.secondary">
          Wettkampf am {day(event.eventDate)} · Meldeschluss {day(event.registrationDeadline)} · Musik bis {day(event.musicDeadline ?? event.eventDate)}
        </Typography>
      </Box>
      {!editable && <Alert severity="info">Der Meldeschluss ist vorbei: Teams und Wertungsrichter:innen können nicht mehr geändert werden. Änderungen und Abmeldungen bitte dem Veranstalter melden.{registration.musicEditable ? ' Musik kann noch hochgeladen werden.' : ''}</Alert>}
      {persons.length === 0 && <Alert severity="info">Zuerst die <Link component={RouterLink} to={`/club/${clubId}/persons`}>Personen des Vereins erfassen</Link>, dann hier Teams bilden.</Alert>}

      {event.definition.disciplines.map((discipline) => {
        const own = teams.filter(t => t.discipline === discipline.key)
        const withMusic = musicParts(discipline)
        return (
          <Paper key={discipline.key} sx={{ p: 2 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
              <Box>
                <Typography variant="h6">{discipline.name} <Typography component="span" color="text.secondary">({own.length} {own.length === 1 ? 'Team' : 'Teams'})</Typography></Typography>
                <Typography variant="body2" color="text.secondary">{disciplineHint(discipline)}</Typography>
              </Box>
              {editable && <Button variant="outlined" disabled={persons.length === 0} onClick={() => setTeamDialog({ discipline, team: null })}>Team hinzufügen</Button>}
            </Stack>
            {own.length > 0 && (
              <Table size="small" sx={{ mt: 1 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Team</TableCell>
                    {discipline.ageClasses && <TableCell>Klasse</TableCell>}
                    <TableCell>Mitglieder</TableCell>
                    {withMusic.length > 0 && <TableCell>Musik</TableCell>}
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {own.map(team => (
                    <TableRow key={team.id}>
                      <TableCell sx={{ verticalAlign: 'top' }}><strong>{team.teamName}</strong></TableCell>
                      {discipline.ageClasses && <TableCell sx={{ verticalAlign: 'top' }}>{team.ageClass}</TableCell>}
                      <TableCell sx={{ verticalAlign: 'top' }}>
                        {team.memberIds.map(id => personName(person(id))).join(', ')}
                        {team.problems.map(problem => <Typography key={problem.code} variant="body2" color="error.main">{problemText(problem, discipline, team, registration)}</Typography>)}
                      </TableCell>
                      {withMusic.length > 0 && <TableCell sx={{ verticalAlign: 'top' }}><MusicCell registration={registration} team={team} parts={withMusic} reload={load} /></TableCell>}
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                        {editable && <IconButton size="small" aria-label={`${team.teamName} ändern`} onClick={() => setTeamDialog({ discipline, team })}><EditIcon fontSize="small" /></IconButton>}
                        {editable && <IconButton size="small" aria-label={`${team.teamName} entfernen`} onClick={async () => { if (window.confirm(`Team ${team.teamName} entfernen?`) && await run(() => api.removeTeam(clubId, eventId, team.id), 'Entfernt')) load() }}><DeleteIcon fontSize="small" /></IconButton>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Paper>
        )
      })}

      {registration.doubleStarts.length > 0 && (
        <Alert severity="error">
          {registration.doubleStarts.map(d => <div key={d.personId + d.discipline}>{personName(person(d.personId))} ist in mehreren Teams derselben Disziplin: {d.teamNames.join(', ')}</div>)}
        </Alert>
      )}

      <Paper sx={{ p: 2 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
          <Box>
            <Typography variant="h6">Wertungsrichter:innen <Typography component="span" color="text.secondary">({judges.length})</Typography></Typography>
            <Typography variant="body2" color="text.secondary">Wen der Verein stellt und wofür die Person eingesetzt werden kann.</Typography>
          </Box>
          {editable && <Button variant="outlined" disabled={persons.length === 0} onClick={() => setJudgeDialog({ judge: null })}>Wertungsrichter:in melden</Button>}
        </Stack>
        {judges.length > 0 && (
          <Table size="small" sx={{ mt: 1 }}>
            <TableHead><TableRow><TableCell>Person</TableCell><TableCell>Einsatz</TableCell><TableCell>Dauer</TableCell><TableCell>Bemerkung</TableCell><TableCell /></TableRow></TableHead>
            <TableBody>
              {judges.map(judge => (
                <TableRow key={judge.personId}>
                  <TableCell>{personName(person(judge.personId))}{inTeams.has(judge.personId) && <Typography variant="caption" color="text.secondary"> · startet auch</Typography>}</TableCell>
                  <TableCell>{judge.skills.length ? judge.skills.map(s => <Chip key={s} label={s} size="small" sx={{ mr: 0.5, mb: 0.5 }} />) : '–'}</TableCell>
                  <TableCell>{judge.availability === 'half' ? 'halber Tag' : judge.availability === 'full' ? 'ganzer Tag' : '–'}</TableCell>
                  <TableCell>{judge.remark}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {editable && <IconButton size="small" aria-label={`${personName(person(judge.personId))} ändern`} onClick={() => setJudgeDialog({ judge })}><EditIcon fontSize="small" /></IconButton>}
                    {editable && <IconButton size="small" aria-label={`${personName(person(judge.personId))} entfernen`} onClick={async () => { if (window.confirm(`${personName(person(judge.personId))} als Wertungsrichter:in entfernen?`) && await run(() => api.removeJudge(clubId, eventId, judge.personId), 'Entfernt')) load() }}><DeleteIcon fontSize="small" /></IconButton>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>

      <Paper sx={{ p: 2 }}>
        <Typography variant="h6" gutterBottom>Anmeldung einreichen</Typography>
        <Typography>
          {inTeams.size} Teilnehmende in {teams.length} {teams.length === 1 ? 'Team' : 'Teams'}, {judges.length} {judges.length === 1 ? 'Wertungsrichter:in' : 'Wertungsrichter:innen'}{missingMusic > 0 ? `, ${missingMusic} ${missingMusic === 1 ? 'Musikstück fehlt' : 'Musikstücke fehlen'} noch` : ''}.
        </Typography>
        {registration.submittedAt
          ? <Alert severity="success" sx={{ mt: 1 }} action={editable && <Button color="inherit" size="small" onClick={async () => { if (await run(() => api.withdraw(clubId, eventId), 'Zurückgezogen')) load() }}>Zurückziehen</Button>}>Eingereicht am {dayTime(registration.submittedAt)}. Wird danach etwas geändert, muss neu eingereicht werden.</Alert>
          : (
            <>
              {open > 0 && <Alert severity="warning" sx={{ mt: 1 }}>Es gibt noch {open} {open === 1 ? 'offenen Punkt' : 'offene Punkte'} bei den Teams (rot markiert).</Alert>}
              {editable && <Button variant="contained" color="success" sx={{ mt: 2 }} disabled={open > 0 || empty} onClick={async () => { if (await run(() => api.submit(clubId, eventId), 'Anmeldung eingereicht')) load() }}>Anmeldung einreichen</Button>}
              {editable && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Bis zum Meldeschluss kann die Anmeldung geändert und neu eingereicht werden. Die Musik kann auch später hochgeladen werden.</Typography>}
              {!editable && <Alert severity="warning" sx={{ mt: 1 }}>Diese Anmeldung wurde nicht eingereicht.</Alert>}
            </>
            )}
      </Paper>

      {teamDialog && <TeamDialog registration={registration} discipline={teamDialog.discipline} team={teamDialog.team} onClose={() => setTeamDialog(null)} onSaved={() => { setTeamDialog(null); load() }} />}
      {judgeDialog && <JudgeDialog registration={registration} judge={judgeDialog.judge} onClose={() => setJudgeDialog(null)} onSaved={() => { setJudgeDialog(null); load() }} />}
    </Stack>
  )
}
