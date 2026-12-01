import { Alert, Box, Button, Chip, Container, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useSnackbar } from 'notistack'
import { ReactNode, useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { JudgingResult, JudgingState, PanelSeat, RegistrationGroupMapping, RegistrationPreview, RegistrationState, ScheduleBlock, ScheduleResult, ScheduleSettings, ScheduleState, Tournament } from '../../contexts/ApiContextInterface'
import { parseError } from '../../lib/common'

const time = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('de-CH') : '–')
const groupKey = (g: { discipline: string, ageClass: string | null }) => `${g.discipline}|${g.ageClass ?? ''}`

function Section ({ title, children }: { title: string, children: ReactNode }) {
  return (
    <Box sx={{ mt: 3, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
      <Typography variant="h6" sx={{ mb: 1 }}>{title}</Typography>
      {children}
    </Box>
  )
}

function List ({ label, items }: { label: string, items: string[] }) {
  if (!items.length) return null
  return (
    <Typography variant="body2" sx={{ mt: 0.5 }}>
      <strong>{label} ({items.length}):</strong> {items.slice(0, 30).join(', ')}{items.length > 30 ? ' …' : ''}
    </Typography>
  )
}

// The registrations of the clubs, as the portal exports them: reading the file for a tournament, saying which
// category each part of a discipline is, numbering the teams, and handing the starts to the plan.
export function Registrations () {
  const { listTournaments, getRegistration, previewRegistration, readRegistration, saveRegistrationMapping, assignStartNumbers, attachRegistrationMusic, getRegistrationCsvUrl, getSchedule, suggestSchedule, getJudging, suggestJudging } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [tournaments, setTournaments] = useState([] as Tournament[])
  const [tournamentId, setTournamentId] = useState('')
  const [state, setState] = useState(null as RegistrationState | null)
  const [file, setFile] = useState(null as File | null)
  const [preview, setPreview] = useState(null as RegistrationPreview | null)
  const [groups, setGroups] = useState([] as RegistrationGroupMapping[])
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  // the suggestion for slots and fields: where the plan stands, the settings being edited, the suggestion shown
  const [schedule, setSchedule] = useState(null as ScheduleState | null)
  const [settings, setSettings] = useState(null as ScheduleSettings | null)
  const [fieldsText, setFieldsText] = useState('')
  const [suggestion, setSuggestion] = useState(null as ScheduleResult | null)
  // the suggestion for the judges: the panels being edited, and the suggestion shown
  const [judging, setJudging] = useState(null as JudgingState | null)
  const [judges, setJudges] = useState(null as JudgingResult | null)

  const fail = (err: unknown) => enqueueSnackbar(parseError(err), { variant: 'error' })

  function showSettings (next: ScheduleSettings) {
    setSettings(next)
    setFieldsText(next.fields.join(', '))
  }

  function show (next: RegistrationState) {
    setState(next)
    setGroups(next.mapping.groups)
    setDirty(false)
    setSuggestion(null)
    // the blocks follow from the teams and the mapping
    if (next.registration) {
      getSchedule(next.tournament.id).then((loaded) => {
        setSchedule(loaded)
        if (loaded) showSettings(loaded.settings)
      }).catch(fail)
      getJudging(next.tournament.id).then(setJudging).catch(fail)
    } else {
      setSchedule(null)
      setSettings(null)
      setJudging(null)
    }
    setJudges(null)
  }

  useEffect(() => {
    listTournaments().then(setTournaments).catch(fail)
  }, [])

  useEffect(() => {
    setState(null)
    setFile(null)
    setPreview(null)
    if (tournamentId) getRegistration(tournamentId).then(show).catch(fail)
  }, [tournamentId])

  async function run (action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const choose = (selected: File | null) => run(async () => {
    if (!selected) return
    setPreview(await previewRegistration(tournamentId, selected))
    setFile(selected)
  })

  const read = () => run(async () => {
    if (!file) return
    const result = await readRegistration(tournamentId, file)
    if (result.applied) {
      enqueueSnackbar('Meldungen eingelesen', { variant: 'success' })
      for (const warning of result.preview.warnings) enqueueSnackbar(warning, { variant: 'info' })
      setFile(null)
      setPreview(null)
      show(await getRegistration(tournamentId))
    } else {
      setPreview(result.preview)
      enqueueSnackbar('Die Meldungen wurden nicht eingelesen', { variant: 'warning' })
    }
  })

  function change (group: RegistrationGroupMapping, values: Partial<RegistrationGroupMapping>) {
    setGroups(groups.map(g => (groupKey(g) === groupKey(group) ? { ...g, ...values } : g)))
    setDirty(true)
  }

  const saveMapping = () => run(async () => {
    show(await saveRegistrationMapping(tournamentId, groups))
    enqueueSnackbar('Zuordnung gespeichert', { variant: 'success' })
  })

  const number = (renumber: boolean) => run(async () => {
    if (renumber && !window.confirm('Alle Teams neu nummerieren? Die bisherigen Startnummern gehen verloren.')) return
    show(await assignStartNumbers(tournamentId, renumber))
    enqueueSnackbar('Startnummern vergeben', { variant: 'success' })
  })

  const attach = () => run(async () => {
    const { attached } = await attachRegistrationMusic(tournamentId)
    enqueueSnackbar(attached ? `${attached} Starts haben ihre Musik erhalten` : 'Keine weitere Musik zuzuordnen', { variant: attached ? 'success' : 'info' })
    show(await getRegistration(tournamentId))
  })

  // a block that used every field keeps using every field when fields are added or taken away
  const changeFields = (text: string) => {
    const before = fieldsText.split(',').map(f => f.trim()).filter(Boolean).length
    const after = text.split(',').map(f => f.trim()).filter(Boolean).length
    setFieldsText(text)
    // (with one field before, nobody can tell which blocks meant "every field")
    if (settings && before > 1 && after > 0 && after !== before) setSettings({ ...settings, blocks: settings.blocks.map(b => (b.fieldsPerSlot === before ? { ...b, fieldsPerSlot: after } : b)) })
    setSuggestion(null)
  }

  const changeBlock = (index: number, values: Partial<ScheduleBlock>) => {
    if (!settings) return
    setSettings({ ...settings, blocks: settings.blocks.map((b, i) => (i === index ? { ...b, ...values } : b)) })
    setSuggestion(null)
  }

  const moveBlock = (index: number, by: number) => {
    if (!settings || index + by < 0 || index + by >= settings.blocks.length) return
    const blocks = [...settings.blocks]
    const [block] = blocks.splice(index, 1)
    blocks.splice(index + by, 0, block)
    setSettings({ ...settings, blocks })
    setSuggestion(null)
  }

  const suggest = (mode: 'all' | 'open', apply: boolean) => run(async () => {
    if (!settings) return
    const fields = fieldsText.split(',').map(f => f.trim()).filter(Boolean)
    const result = await suggestSchedule(tournamentId, { ...settings, fields }, mode, apply)
    if (result.applied) {
      enqueueSnackbar('Einteilung in den Plan übernommen', { variant: 'success' })
      show(await getRegistration(tournamentId))
    } else {
      showSettings(result.settings)
      setSuggestion(result)
      if (apply) enqueueSnackbar('Die Einteilung wurde nicht übernommen', { variant: 'warning' })
    }
  })

  const changePanel = (block: number, criteriaName: string, values: Partial<PanelSeat>) => {
    if (!judging) return
    setJudging({ ...judging, blocks: judging.blocks.map((b, i) => (i === block ? { ...b, panel: b.panel.map(seat => (seat.criteriaName === criteriaName ? { ...seat, ...values } : seat)) } : b)) })
    setJudges(null)
  }

  const suggestJudges = (apply: boolean) => run(async () => {
    if (!judging) return
    const result = await suggestJudging(tournamentId, judging.settings, judging.blocks.map(b => b.panel), apply)
    setJudging(result)
    if (result.applied) {
      enqueueSnackbar('Wertungsrichter in den Plan übernommen', { variant: 'success' })
      setJudges(null)
    } else {
      setJudges(result)
      if (apply) enqueueSnackbar('Die Wertungsrichter wurden nicht übernommen', { variant: 'warning' })
    }
  })

  const registration = state?.registration
  const disciplines = registration?.definition.disciplines ?? []
  const disciplineOf = (key: string) => disciplines.find(d => d.key === key)
  const categoryNames = (state?.categories ?? []).map(c => c.categoryName).sort((a, b) => a.localeCompare(b))
  const unnumbered = (state?.teams ?? []).filter(t => t.number === null).length
  const starts = state?.starts

  return (
    <Container maxWidth="lg" sx={{ pb: 8 }}>
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Meldungen der Vereine
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
        Die Vereine melden Teams, Wertungsrichter:innen und Musik im Portal. Hier wird die Datei des Portals für einen Wettkampf eingelesen. Aus den Teams entstehen die Starts,
        die im Plan Slot und Feld erhalten.
      </Typography>

      <TextField select fullWidth margin="normal" label="Wettkampf" value={tournamentId} onChange={e => setTournamentId(e.target.value)}>
        {tournaments.map(t => <MenuItem key={t.id} value={t.id}>{t.tournamentName}</MenuItem>)}
      </TextField>

      {state && (
        <>
          <Section title="1. Datei des Portals einlesen">
            {registration
              ? (
                <Typography variant="body2">
                  Eingelesen am {time(registration.importedAt)}: «{registration.eventName}», Stand des Portals {time(registration.exportedAt)}, {registration.clubs} Vereine, {state.teams.length} Teams,{' '}
                  {registration.persons} Personen, {state.judges.length} Wertungsrichter:innen.
                </Typography>
                )
              : <Typography variant="body2">Für diesen Wettkampf sind noch keine Meldungen eingelesen.</Typography>}
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Im Portal unter dem Wettkampf: «Meldungen mit Musik (zip)». Die Datei kann jederzeit neu eingelesen werden (Nachmeldungen, Abmeldungen): Zuordnung und Startnummern bleiben.
            </Typography>
            <Button component="label" variant="contained" disabled={busy} sx={{ mt: 1 }}>
              Datei wählen
              <input type="file" hidden accept=".zip,.json,application/zip,application/json" onChange={(e) => { choose(e.target.files?.[0] ?? null); e.target.value = '' }} />
            </Button>
            {file && preview && (
              <Box sx={{ mt: 2 }}>
                <Typography variant="subtitle1">Vorschau: {file.name}</Typography>
                {preview.errors.length > 0 && (
                  <Alert severity="error" sx={{ mb: 1 }}>
                    <strong>Die Datei kann so nicht eingelesen werden:</strong>
                    <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>{preview.errors.slice(0, 30).map((e, i) => <li key={i}>{e}</li>)}</ul>
                  </Alert>
                )}
                {preview.warnings.length > 0 && (
                  <Alert severity="warning" sx={{ mb: 1 }}>
                    <ul style={{ margin: 0, paddingLeft: '18px' }}>{preview.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul>
                  </Alert>
                )}
                {preview.event && (
                  <Typography variant="body2">
                    «{preview.event.eventName}», Stand des Portals {time(preview.exportedAt)}: {preview.clubs} Vereine, {preview.teams} Teams, {preview.persons} Personen, {preview.judges} Wertungsrichter:innen,{' '}
                    {preview.musicFiles} Musikdateien (gemeldet: {preview.musicNamed})
                  </Typography>
                )}
                <List label="Neue Teams" items={preview.added} />
                <List label="Geänderte Teams" items={preview.changed} />
                <List label="Nicht mehr gemeldet" items={preview.removed} />
                <Stack direction="row" gap={2} sx={{ mt: 1 }}>
                  <Button variant="contained" color="success" disabled={busy || preview.errors.length > 0} onClick={read}>Einlesen</Button>
                  <Button onClick={() => { setFile(null); setPreview(null) }}>Verwerfen</Button>
                </Stack>
              </Box>
            )}
          </Section>

          {registration && (
            <>
              <Section title="2. Was ein Team zeigt, ist welche Kategorie">
                <Typography variant="body2" color="text.secondary">
                  Pro Disziplin und Altersklasse: die Kategorie des Regelwerks für jeden Teil und die erste Startnummer der Gruppe. Vorschläge kommen aus den Namen, bitte prüfen.
                  Ein Teil ohne Kategorie wird an diesem Wettkampf nicht gewertet.
                </Typography>
                <Table size="small" sx={{ mt: 1 }}>
                  <TableHead>
                    <TableRow><TableCell>Gruppe</TableCell><TableCell>Teil</TableCell><TableCell>Kategorie des Regelwerks</TableCell><TableCell>Erste Startnummer</TableCell></TableRow>
                  </TableHead>
                  <TableBody>
                    {groups.map((group) => {
                      const discipline = disciplineOf(group.discipline)
                      const teams = state.groups.find(g => groupKey(g) === groupKey(group))?.teams ?? 0
                      const parts = discipline?.parts ?? []
                      return parts.map((part, i) => (
                        <TableRow key={`${groupKey(group)}|${part.key}`}>
                          {i === 0 && (
                            <TableCell rowSpan={parts.length} sx={{ verticalAlign: 'top' }}>
                              <strong>{discipline?.name ?? group.discipline}{group.ageClass ? ` ${group.ageClass}` : ''}</strong>
                              <Typography variant="body2" color="text.secondary">{teams} {teams === 1 ? 'Team' : 'Teams'}</Typography>
                            </TableCell>
                          )}
                          <TableCell>{part.name}</TableCell>
                          <TableCell>
                            <TextField select size="small" fullWidth value={group.categories[part.key] ?? ''} onChange={e => change(group, { categories: { ...group.categories, [part.key]: e.target.value } })}>
                              <MenuItem value="">– nicht gewertet –</MenuItem>
                              {categoryNames.map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}
                            </TextField>
                          </TableCell>
                          {i === 0 && (
                            <TableCell rowSpan={parts.length} sx={{ verticalAlign: 'top', width: 160 }}>
                              <TextField size="small" type="number" value={group.firstNumber ?? ''} onChange={e => change(group, { firstNumber: e.target.value === '' ? null : Number(e.target.value) })} />
                            </TableCell>
                          )}
                        </TableRow>
                      ))
                    })}
                  </TableBody>
                </Table>
                <Stack direction="row" gap={2} alignItems="center" sx={{ mt: 2 }}>
                  <Button variant="contained" disabled={busy || !dirty} onClick={saveMapping}>Zuordnung speichern</Button>
                  {dirty && <Typography variant="body2" color="warning.main">Noch nicht gespeichert</Typography>}
                </Stack>
                {!dirty && state.unmapped.length > 0 && (
                  <Alert severity="warning" sx={{ mt: 1 }}>Ohne Kategorie, also ohne Starts: {state.unmapped.join('; ')}</Alert>
                )}
              </Section>

              <Section title="3. Startnummern">
                <Typography variant="body2">
                  {state.teams.length - unnumbered} von {state.teams.length} Teams haben eine Startnummer.
                  Neue Teams erhalten die nächste freie Nummer ihrer Gruppe, die Vereine wechseln sich ab; wer eine Nummer hat, behält sie.
                </Typography>
                <Stack direction="row" gap={2} sx={{ mt: 1 }}>
                  <Button variant="contained" disabled={busy || dirty || unnumbered === 0} onClick={() => number(false)}>Fehlende Startnummern vergeben</Button>
                  <Button disabled={busy || dirty} onClick={() => number(true)}>Alle neu nummerieren</Button>
                </Stack>
                <Table size="small" sx={{ mt: 1 }}>
                  <TableHead><TableRow><TableCell>Nr.</TableCell><TableCell>Team</TableCell><TableCell>Gruppe</TableCell><TableCell>Verein</TableCell><TableCell>Mitglieder</TableCell></TableRow></TableHead>
                  <TableBody>
                    {[...state.teams].sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || a.performerName.localeCompare(b.performerName)).map(team => (
                      <TableRow key={team.teamId}>
                        <TableCell>{team.number ?? '–'}</TableCell>
                        <TableCell>{team.performerName}</TableCell>
                        <TableCell>{disciplineOf(team.discipline)?.name ?? team.discipline}{team.ageClass ? ` ${team.ageClass}` : ''}</TableCell>
                        <TableCell>{team.clubName}</TableCell>
                        <TableCell>{team.members.join(', ')}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Section>

              {settings && schedule && (
                <Section title="4. Einteilung vorschlagen: Slots und Felder">
                  <Typography variant="body2" color="text.secondary">
                    Das Programm besteht aus Blöcken, in der Reihenfolge von oben nach unten. Die Starts eines Blocks füllen Slot um Slot, nach Disziplin, Altersklasse und Startnummer.
                    Zwei Teams mit einer gemeinsamen Person starten nie im selben Slot. Wertungsrichter werden nicht eingeteilt.
                  </Typography>
                  <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 2 }}>
                    <TextField size="small" label="Felder (mit Komma getrennt)" value={fieldsText} onChange={e => changeFields(e.target.value)} sx={{ minWidth: 260 }} />
                    <TextField size="small" type="number" label="Erster Slot" value={settings.firstSlot} onChange={(e) => { setSettings({ ...settings, firstSlot: Number(e.target.value) }); setSuggestion(null) }} sx={{ width: 120 }} />
                    <TextField size="small" type="time" label="Beginn" value={settings.startTime ?? ''} onChange={(e) => { setSettings({ ...settings, startTime: e.target.value || null }); setSuggestion(null) }} InputLabelProps={{ shrink: true }} sx={{ width: 140 }} />
                  </Stack>
                  <Table size="small" sx={{ mt: 1 }}>
                    <TableHead>
                      <TableRow><TableCell>Block</TableCell><TableCell>Wer</TableCell><TableCell>Felder gleichzeitig</TableCell><TableCell>Minuten pro Slot</TableCell><TableCell>Reihenfolge</TableCell></TableRow>
                    </TableHead>
                    <TableBody>
                      {settings.blocks.map((block, i) => (
                        <TableRow key={i}>
                          <TableCell><TextField size="small" fullWidth value={block.title} onChange={e => changeBlock(i, { title: e.target.value })} /></TableCell>
                          <TableCell>
                            <Typography variant="body2" color="text.secondary">
                              {block.items.map(item => `${disciplineOf(item.discipline)?.name ?? item.discipline}${item.ageClass ? ` ${item.ageClass}` : ''}`).join(', ')}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ width: 150 }}><TextField size="small" type="number" value={block.fieldsPerSlot} onChange={e => changeBlock(i, { fieldsPerSlot: Number(e.target.value) })} /></TableCell>
                          <TableCell sx={{ width: 150 }}><TextField size="small" type="number" value={block.minutesPerSlot ?? ''} onChange={e => changeBlock(i, { minutesPerSlot: e.target.value === '' ? null : Number(e.target.value) })} /></TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            <Button size="small" disabled={i === 0} onClick={() => moveBlock(i, -1)} aria-label={`${block.title} nach oben`}>↑</Button>
                            <Button size="small" disabled={i === settings.blocks.length - 1} onClick={() => moveBlock(i, 1)} aria-label={`${block.title} nach unten`}>↓</Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {schedule.judged > 0 && (
                    <Alert severity="info" sx={{ mt: 1 }}>{schedule.judged} Starts sind schon gewertet: Der Plan wird nicht mehr neu eingeteilt, offene Starts können angehängt werden.</Alert>
                  )}
                  <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 2 }}>
                    <Button variant="contained" disabled={busy || dirty || schedule.judged > 0} onClick={() => suggest('all', false)}>Vorschlag für alle Starts</Button>
                    <Button variant="outlined" disabled={busy || dirty || schedule.unscheduled === 0} onClick={() => suggest('open', false)}>
                      Nur die {schedule.unscheduled} offenen Starts anhängen (ab Slot {Math.max(settings.firstSlot, schedule.lastSlot + 1)})
                    </Button>
                  </Stack>
                  {suggestion && (
                    <Box sx={{ mt: 2 }}>
                      <Typography variant="subtitle1">
                        Vorschlag: {suggestion.proposal.slots.length} Slots{suggestion.proposal.slots[0]?.time ? `, ${suggestion.proposal.slots[0].time} bis ${suggestion.proposal.endTime ?? '?'}` : ''} ·{' '}
                        {suggestion.plan.added} Starts neu im Plan, {suggestion.plan.changed} verschoben, {suggestion.plan.unchanged} unverändert
                      </Typography>
                      {suggestion.plan.errors.length > 0 && (
                        <Alert severity="error" sx={{ mt: 1 }}>
                          <ul style={{ margin: 0, paddingLeft: '18px' }}>{suggestion.plan.errors.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul>
                        </Alert>
                      )}
                      {suggestion.proposal.warnings.length > 0 && (
                        <Alert severity="warning" sx={{ mt: 1 }}>
                          <ul style={{ margin: 0, paddingLeft: '18px' }}>{suggestion.proposal.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul>
                        </Alert>
                      )}
                      <Table size="small" sx={{ mt: 1 }}>
                        <TableHead>
                          <TableRow>
                            <TableCell>Slot</TableCell><TableCell>Zeit</TableCell><TableCell>Block</TableCell>
                            {suggestion.settings.fields.map(field => <TableCell key={field}>{field}</TableCell>)}
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {suggestion.proposal.slots.map(slot => (
                            <TableRow key={slot.slotNumber}>
                              <TableCell>{slot.slotNumber}</TableCell><TableCell>{slot.time ?? ''}</TableCell><TableCell>{slot.block}</TableCell>
                              {suggestion.settings.fields.map((field) => {
                                const start = slot.starts.find(x => x.locationName === field)
                                return (
                                  <TableCell key={field}>
                                    {start && <>{start.performerNumber ?? ''} {start.performerName}<Typography variant="caption" color="text.secondary" display="block">{start.clubName}</Typography></>}
                                  </TableCell>
                                )
                              })}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      <Stack direction="row" gap={2} sx={{ mt: 2 }}>
                        <Button variant="contained" color="success" disabled={busy || suggestion.plan.errors.length > 0 || suggestion.proposal.slots.length === 0} onClick={() => suggest(suggestion.mode, true)}>In den Plan übernehmen</Button>
                        <Button onClick={() => setSuggestion(null)}>Verwerfen</Button>
                      </Stack>
                    </Box>
                  )}
                </Section>
              )}

              {starts && (
                <Section title="5. Starts und Plan">
                  <Stack direction="row" gap={1} flexWrap="wrap">
                    <Chip color="success" label={`${starts.scheduled.length} Starts im Plan`} />
                    <Chip color={starts.unscheduled.length ? 'warning' : 'default'} label={`${starts.unscheduled.length} Starts noch ohne Slot und Feld`} />
                    {starts.notRegistered.length > 0 && <Chip color="error" label={`${starts.notRegistered.length} im Plan, aber nicht gemeldet`} />}
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    Die Plan-Vorlage enthält alle Starts mit Startnummer: die geplanten mit Slot, Feld und Wertungsrichtern, die übrigen mit leeren Spalten. Slot und Feld eintragen und unter
                    «Turnier Plan verwalten» einlesen. Zeilen ohne Slot und Feld bleiben offen.
                  </Typography>
                  <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 1 }}>
                    <Button variant="contained" href={getRegistrationCsvUrl(tournamentId, 'plan-template')}>Plan-Vorlage (csv)</Button>
                    <Button variant="outlined" href={getRegistrationCsvUrl(tournamentId, 'participants')}>Teilnehmende (csv)</Button>
                    <Button variant="outlined" href={getRegistrationCsvUrl(tournamentId, 'judges')}>Wertungsrichter:innen (csv)</Button>
                    <Button href="/admin/plan">Zum Plan</Button>
                  </Stack>
                  {starts.notRegistered.length > 0 && (
                    <Alert severity="warning" sx={{ mt: 1 }}>
                      Im Plan, aber von keinem Team gemeldet (abgemeldet, umbenannt oder von Hand geplant): {starts.notRegistered.slice(0, 20).map(p => `${p.performerName} · ${p.categoryName} (Slot ${p.slotNumber})`).join('; ')}
                      {starts.notRegistered.length > 20 ? ' …' : ''}
                    </Alert>
                  )}
                </Section>
              )}

              {judging && (
                <Section title="6. Wertungsrichter vorschlagen">
                  <Typography variant="body2" color="text.secondary">
                    Für die {judging.planned} eingeplanten Starts: wie viele Wertungsrichter pro Kriterium, und wer von den {judging.judges} gemeldeten dafür in Frage kommt.
                    Die Felder eines Slots teilen sich die Geräte der Reihe nach (bei drei pro Feld: J1–J3, J4–J6 …). Wer in einem der nächsten Slots selbst startet, wird nicht eingesetzt;
                    wer an einem Gerät sass, bleibt dort; sonst kommt zuerst, wer am wenigsten gewertet hat und nicht vom Verein des Teams ist. Es ist ein Entwurf: Korrekturen im Plan.
                  </Typography>
                  <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 2 }}>
                    <TextField size="small" type="number" label="Anzahl Geräte" value={judging.settings.devices} onChange={(e) => { setJudging({ ...judging, settings: { ...judging.settings, devices: Number(e.target.value) } }); setJudges(null) }} sx={{ width: 150 }} />
                    <TextField size="small" type="number" label="Slots Vorlauf vor eigenem Start" value={judging.settings.buffer} onChange={(e) => { setJudging({ ...judging, settings: { ...judging.settings, buffer: Number(e.target.value) } }); setJudges(null) }} sx={{ width: 240 }} />
                  </Stack>
                  <Table size="small" sx={{ mt: 1 }}>
                    <TableHead>
                      <TableRow><TableCell>Block</TableCell><TableCell>Kriterium</TableCell><TableCell>Wertungsrichter pro Start</TableCell><TableCell>Wer kann das</TableCell></TableRow>
                    </TableHead>
                    <TableBody>
                      {judging.blocks.map((block, i) => block.panel.map((seat, k) => (
                        <TableRow key={`${i}|${seat.criteriaName}`}>
                          {k === 0 && (
                            <TableCell rowSpan={block.panel.length} sx={{ verticalAlign: 'top' }}>
                              <strong>{block.title}</strong>
                              <Typography variant="body2" color="text.secondary">{block.starts} Starts im Plan</Typography>
                            </TableCell>
                          )}
                          <TableCell>{seat.criteriaName}</TableCell>
                          <TableCell sx={{ width: 190 }}><TextField size="small" type="number" value={seat.judges} onChange={e => changePanel(i, seat.criteriaName, { judges: Number(e.target.value) })} /></TableCell>
                          <TableCell>
                            <TextField select size="small" fullWidth value={seat.skill ?? ''} onChange={e => changePanel(i, seat.criteriaName, { skill: e.target.value || null })}>
                              <MenuItem value="">– alle gemeldeten –</MenuItem>
                              {judging.skills.map(skill => <MenuItem key={skill} value={skill}>{skill}</MenuItem>)}
                            </TextField>
                          </TableCell>
                        </TableRow>
                      )))}
                    </TableBody>
                  </Table>
                  {judging.blocks.every(b => b.panel.length === 0) && <Alert severity="info" sx={{ mt: 1 }}>Noch ist kein Start eingeplant: zuerst Slots und Felder vergeben.</Alert>}
                  <Button variant="contained" sx={{ mt: 2 }} disabled={busy || dirty || judging.planned === 0} onClick={() => suggestJudges(false)}>Vorschlag anzeigen</Button>
                  {judges && (
                    <Box sx={{ mt: 2 }}>
                      <Typography variant="subtitle1">
                        Vorschlag für {judges.slots.reduce((sum, slot) => sum + slot.starts.length, 0)} Starts in {judges.slots.length} Slots · {judges.plan.changed} Starts erhalten andere Wertungsrichter, {judges.plan.unchanged} bleiben
                      </Typography>
                      {judges.plan.errors.length > 0 && (
                        <Alert severity="error" sx={{ mt: 1 }}>
                          <ul style={{ margin: 0, paddingLeft: '18px' }}>{judges.plan.errors.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul>
                        </Alert>
                      )}
                      {judges.warnings.length > 0 && (
                        <Alert severity="warning" sx={{ mt: 1 }}>
                          <ul style={{ margin: 0, paddingLeft: '18px' }}>{judges.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul>
                        </Alert>
                      )}
                      <Typography variant="body2" sx={{ mt: 1 }}>
                        <strong>Einsätze (Slots):</strong> {judges.load.filter(l => l.slots > 0).map(l => `${l.name} ${l.slots}`).join(' · ')}
                      </Typography>
                      <Table size="small" sx={{ mt: 1 }}>
                        <TableHead><TableRow><TableCell>Slot</TableCell><TableCell>Block</TableCell><TableCell>Feld</TableCell><TableCell>Start</TableCell><TableCell>Wertungsrichter</TableCell></TableRow></TableHead>
                        <TableBody>
                          {judges.slots.flatMap(slot => slot.starts.map((start, k) => (
                            <TableRow key={`${slot.slotNumber}|${start.locationName}`}>
                              {k === 0 && <TableCell rowSpan={slot.starts.length} sx={{ verticalAlign: 'top' }}>{slot.slotNumber}</TableCell>}
                              {k === 0 && <TableCell rowSpan={slot.starts.length} sx={{ verticalAlign: 'top' }}>{slot.block}</TableCell>}
                              <TableCell>{start.locationName}</TableCell>
                              <TableCell>{start.performerNumber ?? ''} {start.performerName}<Typography variant="caption" color="text.secondary" display="block">{start.clubName}</Typography></TableCell>
                              <TableCell>
                                {start.seats.map(seat => (
                                  <Typography key={seat.device} variant="body2" color={seat.judgeName ? 'text.primary' : 'warning.main'}>
                                    {seat.device} {seat.judgeName ?? 'offen'} <Typography component="span" variant="caption" color="text.secondary">{seat.criteriaName}</Typography>
                                  </Typography>
                                ))}
                              </TableCell>
                            </TableRow>
                          )))}
                        </TableBody>
                      </Table>
                      <Stack direction="row" gap={2} sx={{ mt: 2 }}>
                        <Button variant="contained" color="success" disabled={busy || judges.plan.errors.length > 0 || judges.slots.length === 0} onClick={() => suggestJudges(true)}>In den Plan übernehmen</Button>
                        <Button onClick={() => setJudges(null)}>Verwerfen</Button>
                      </Stack>
                    </Box>
                  )}
                </Section>
              )}

              <Section title="7. Musik">
                <Typography variant="body2">
                  {state.music.wanted} Starts bringen Musik mit. {state.music.scheduled} davon sind im Plan, {state.music.attached} haben ihre Musik am Start (sichtbar unter «Musik der Teams und Jingles»).
                  Wird ein Start eingeplant, erhält er seine Musik von selbst; von Hand hochgeladene Musik wird nie ersetzt.
                </Typography>
                {state.music.missing.length > 0 && (
                  <Alert severity="warning" sx={{ mt: 1 }}>
                    Gemeldet, aber nicht auf diesem Rechner (die Zip-Datei mit Musik einlesen): {state.music.missing.slice(0, 10).join(', ')}{state.music.missing.length > 10 ? ' …' : ''}
                  </Alert>
                )}
                <Button sx={{ mt: 1 }} disabled={busy || state.music.scheduled === state.music.attached} onClick={attach}>Musik jetzt zuordnen</Button>
              </Section>
            </>
          )}
        </>
      )}
    </Container>
  )
}
