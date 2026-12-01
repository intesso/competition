import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography
} from '@mui/material'
import DeleteIcon from '@mui/icons-material/Delete'
import EditIcon from '@mui/icons-material/Edit'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { ManagedPlan, PlanJudge, PlannedPerformance, PlanPreview, PlanResult, StoredPerformance, Tournament } from '../../contexts/ApiContextInterface'
import { compareNatural, parseError } from '../../lib/common'

const FIELDS: { [field: string]: string } = {
  slotNumber: 'Slot',
  locationName: 'Feld',
  categoryName: 'Kategorie',
  performerName: 'Name',
  performerNumber: 'Startnummer',
  clubName: 'Verein',
  judges: 'Wertungsrichter'
}

const emptyPerformance = (): PlannedPerformance => ({
  performanceName: '',
  slotNumber: 1,
  locationName: '',
  categoryName: '',
  performerName: '',
  performerNumber: null,
  clubName: '',
  judges: []
})

// What a plan from a file, or a single change, does to the stored plan.
function Preview ({ preview }: { preview: PlanPreview }) {
  return (
    <Box>
      {preview.errors.length > 0 && (
        <Alert severity="error" sx={{ mb: 1 }}>
          <strong>Der Plan kann so nicht übernommen werden:</strong>
          <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
            {preview.errors.slice(0, 30).map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
          {preview.errors.length > 30 && <div>… und {preview.errors.length - 30} weitere</div>}
        </Alert>
      )}
      <Typography>
        <strong>{preview.added.length}</strong> neu · <strong>{preview.changed.length}</strong> geändert · <strong>{preview.removed.length}</strong> entfernt ·{' '}
        {preview.unchanged} unverändert
      </Typography>
      {(preview.unscheduled?.length ?? 0) > 0 && (
        <Alert severity="info" sx={{ mt: 1 }}>
          {preview.unscheduled?.length} Starts der Datei haben noch keinen Slot und kein Feld: Sie sind noch nicht eingeteilt und werden nicht übernommen.
        </Alert>
      )}
      {preview.losingJudgements.length > 0 && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          Diese Starts sind schon gewertet. Ihre Wertungen werden gelöscht: {preview.losingJudgements.join(', ')}
        </Alert>
      )}
      {preview.added.length > 0 && (
        <Box sx={{ mt: 1 }}>
          <Typography variant="subtitle2">Neu</Typography>
          {preview.added.slice(0, 50).map((p) => (
            <Typography key={p.performanceName} variant="body2">
              Slot {p.slotNumber} · {p.locationName} · {p.performerName} ({p.clubName}) · {p.categoryName}
            </Typography>
          ))}
          {preview.added.length > 50 && <Typography variant="body2">… und {preview.added.length - 50} weitere</Typography>}
        </Box>
      )}
      {preview.changed.length > 0 && (
        <Box sx={{ mt: 1 }}>
          <Typography variant="subtitle2">Geändert</Typography>
          {preview.changed.slice(0, 50).map((c) => (
            <Typography key={c.performanceName} variant="body2">
              {c.performanceName}: {c.changes.map((ch) => `${FIELDS[ch.field] ?? ch.field} ${ch.from || '–'} → ${ch.to || '–'}`).join('; ') || 'neuer Name'}
              {c.judged && ' (gewertet)'}
            </Typography>
          ))}
          {preview.changed.length > 50 && <Typography variant="body2">… und {preview.changed.length - 50} weitere</Typography>}
        </Box>
      )}
      {preview.removed.length > 0 && (
        <Box sx={{ mt: 1 }}>
          <Typography variant="subtitle2">Entfernt</Typography>
          {preview.removed.slice(0, 50).map((p) => (
            <Typography key={p.performanceId} variant="body2">
              Slot {p.slotNumber} · {p.locationName} · {p.performerName} ({p.clubName}) · {p.categoryName}
              {p.judged && ' (gewertet)'}
            </Typography>
          ))}
          {preview.removed.length > 50 && <Typography variant="body2">… und {preview.removed.length - 50} weitere</Typography>}
        </Box>
      )}
    </Box>
  )
}

// The plan of a tournament, managed here instead of importing it with scripts: read a csv file with a preview of
// what changes, change single performances, export the plan again.
export function ManagePlan () {
  const { listTournaments, getManagedPlan, previewPlan, applyPlan, savePlannedPerformance, removePlannedPerformance, getPlanExportUrl, getEventPackageUrl } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [tournaments, setTournaments] = useState([] as Tournament[])
  const [tournamentId, setTournamentId] = useState('')
  const [plan, setPlan] = useState(null as ManagedPlan | null)
  // a plan file that was read and what it would change
  const [file, setFile] = useState(null as { name: string, csv: string } | null)
  const [removeMissing, setRemoveMissing] = useState(true)
  const [preview, setPreview] = useState(null as PlanPreview | null)
  const [confirmed, setConfirmed] = useState(false)
  // the performance in the dialog (performanceId null: a new one), and what has to be confirmed for it
  const [edit, setEdit] = useState(null as { performanceId: string | null, judged: boolean, performance: PlannedPerformance } | null)
  const [editResult, setEditResult] = useState(null as PlanResult | null)
  const [remove, setRemove] = useState(null as StoredPerformance | null)
  const [removeResult, setRemoveResult] = useState(null as PlanResult | null)

  const fail = (err: unknown) => enqueueSnackbar(parseError(err), { variant: 'error' })

  useEffect(() => {
    listTournaments().then(setTournaments).catch(fail)
  }, [])

  async function load () {
    if (!tournamentId) return
    try {
      setPlan(await getManagedPlan(tournamentId))
    } catch (err) {
      fail(err)
    }
  }

  useEffect(() => {
    setPlan(null)
    setFile(null)
    setPreview(null)
    load()
  }, [tournamentId])

  // ---------- a plan from a file ----------

  async function showPreview (csv: string, name: string, withRemoveMissing: boolean) {
    try {
      setConfirmed(false)
      setPreview(await previewPlan(tournamentId, csv, withRemoveMissing))
      setFile({ name, csv })
    } catch (err) {
      fail(err)
    }
  }

  async function readFile (selected: File | undefined) {
    if (!selected) return
    showPreview(await selected.text(), selected.name, removeMissing)
  }

  async function apply () {
    if (!file) return
    try {
      const result = await applyPlan(tournamentId, file.csv, removeMissing, confirmed)
      setPreview(result.preview)
      if (result.applied) {
        enqueueSnackbar('Plan übernommen', { variant: 'success' })
        setFile(null)
        setPreview(null)
        await load()
      } else {
        enqueueSnackbar('Der Plan wurde nicht übernommen', { variant: 'warning' })
      }
    } catch (err) {
      fail(err)
    }
  }

  // ---------- single performances ----------

  async function save (confirmJudgements: boolean) {
    if (!edit) return
    // a performance without a name of its own is named like the plan files do it
    const named = edit.performance.performanceName.trim() ? edit.performance : { ...edit.performance, performanceName: `${edit.performance.categoryName}-${edit.performance.performerName}` }
    try {
      const result = await savePlannedPerformance(tournamentId, edit.performanceId, named, confirmJudgements)
      if (result.applied) {
        enqueueSnackbar('Start gespeichert', { variant: 'success' })
        setEdit(null)
        setEditResult(null)
        await load()
      } else {
        setEditResult(result)
      }
    } catch (err) {
      fail(err)
    }
  }

  async function removePerformance (confirmJudgements: boolean) {
    if (!remove) return
    try {
      const result = await removePlannedPerformance(tournamentId, remove.performanceId, confirmJudgements)
      if (result.applied) {
        enqueueSnackbar('Start entfernt', { variant: 'success' })
        setRemove(null)
        setRemoveResult(null)
        await load()
      } else {
        setRemoveResult(result)
      }
    } catch (err) {
      fail(err)
    }
  }

  const change = (values: Partial<PlannedPerformance>) => edit && setEdit({ ...edit, performance: { ...edit.performance, ...values } })
  const changeJudge = (index: number, values: Partial<PlanJudge>) => edit && change({ judges: edit.performance.judges.map((j, i) => (i === index ? { ...j, ...values } : j)) })

  const performances = [...(plan?.performances ?? [])].sort((a, b) => a.slotNumber - b.slotNumber || compareNatural(a.locationName, b.locationName))
  const needsConfirmation = !!preview && preview.losingJudgements.length > 0

  return (
    <Container maxWidth="lg">
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Turnier Plan verwalten
      </Typography>

      <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 3 }}>
        <TextField select label="Wettkampf" sx={{ minWidth: 280 }} value={tournamentId} onChange={(e) => setTournamentId(e.target.value)}>
          {tournaments.map((t) => (
            <MenuItem key={t.id} value={t.id}>
              {t.tournamentName}
            </MenuItem>
          ))}
        </TextField>
        {plan && (
          <>
            <Button component="label" variant="contained">
              Plan aus Datei einlesen (csv)
              <input
                type="file"
                hidden
                accept=".csv,text/csv"
                onChange={(e) => {
                  readFile(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </Button>
            <Button variant="outlined" href={getPlanExportUrl(tournamentId)}>
              Als csv exportieren
            </Button>
            <Button variant="outlined" onClick={() => { setEditResult(null); setEdit({ performanceId: null, judged: false, performance: emptyPerformance() }) }}>
              Neuer Start
            </Button>
          </>
        )}
      </Stack>

      {plan && (
        <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 2 }}>
          <Typography variant="body2">
            Wettkampf-Paket (Regelwerk, Plan, Rekorde, Anzeigen und Resultate als eine Zip-Datei):
          </Typography>
          <Button size="small" variant="outlined" href={getEventPackageUrl(tournamentId, false)}>
            Exportieren
          </Button>
          <Button size="small" variant="outlined" href={getEventPackageUrl(tournamentId, true)}>
            Mit Ton exportieren
          </Button>
        </Stack>
      )}

      {file && preview && (
        <Box sx={{ mt: 3, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
          <Typography variant="h6">Vorschau: {file.name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Noch ist nichts geändert. Übernommen wird alles oder nichts.
          </Typography>
          <Preview preview={preview} />
          <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 2 }}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={removeMissing}
                  onChange={(e) => {
                    setRemoveMissing(e.target.checked)
                    showPreview(file.csv, file.name, e.target.checked)
                  }}
                />
              }
              label="Starts entfernen, die in der Datei fehlen"
            />
            {needsConfirmation && (
              <FormControlLabel control={<Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />} label="Wertungen dieser Starts löschen" />
            )}
            <Button variant="contained" color="success" disabled={preview.errors.length > 0 || (needsConfirmation && !confirmed)} onClick={apply}>
              Übernehmen
            </Button>
            <Button onClick={() => { setFile(null); setPreview(null) }}>
              Verwerfen
            </Button>
          </Stack>
        </Box>
      )}

      {plan && (
        <Box sx={{ mt: 3, mb: 6, overflowX: 'auto' }}>
          <Typography variant="h6">
            {performances.length} Starts in {new Set(performances.map((p) => p.slotNumber)).size} Slots
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Slot</TableCell>
                <TableCell>Feld</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Verein</TableCell>
                <TableCell>Kategorie</TableCell>
                <TableCell>Wertungsrichter</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {performances.map((p) => (
                <TableRow key={p.performanceId}>
                  <TableCell>{p.slotNumber}</TableCell>
                  <TableCell>{p.locationName}</TableCell>
                  <TableCell>
                    {p.performerName}
                    {p.performerNumber !== null && ` | ${p.performerNumber}`}
                    {p.judged && <Chip size="small" color="success" label="gewertet" sx={{ ml: 1 }} />}
                  </TableCell>
                  <TableCell>{p.clubName}</TableCell>
                  <TableCell>{p.categoryName}</TableCell>
                  <TableCell>{[...new Set(p.judges.map((j) => j.judgeId))].sort(compareNatural).join(', ')}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    <IconButton aria-label={`${p.performerName} bearbeiten`} onClick={() => { setEditResult(null); setEdit({ performanceId: p.performanceId, judged: p.judged, performance: { ...p, judges: p.judges.map((j) => ({ ...j })) } }) }}>
                      <EditIcon />
                    </IconButton>
                    <IconButton aria-label={`${p.performerName} entfernen`} onClick={() => { setRemoveResult(null); setRemove(p) }}>
                      <DeleteIcon />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}

      <Dialog open={!!edit} onClose={() => setEdit(null)} maxWidth="md" fullWidth>
        {edit && (
          <>
            <DialogTitle>{edit.performanceId ? 'Start bearbeiten' : 'Neuer Start'}</DialogTitle>
            <DialogContent>
              <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 1 }}>
                <TextField label="Slot" type="number" sx={{ width: 100 }} value={edit.performance.slotNumber} onChange={(e) => change({ slotNumber: parseInt(e.target.value) || 0 })} />
                <TextField label="Feld" sx={{ width: 120 }} value={edit.performance.locationName} onChange={(e) => change({ locationName: e.target.value })} />
                <TextField label="Name (Athlet:in oder Team)" sx={{ flex: 1, minWidth: 220 }} value={edit.performance.performerName} onChange={(e) => change({ performerName: e.target.value })} />
                <TextField
                  label="Startnummer"
                  sx={{ width: 130 }}
                  value={edit.performance.performerNumber ?? ''}
                  onChange={(e) => change({ performerNumber: e.target.value.trim() === '' ? null : parseInt(e.target.value) || 0 })}
                />
              </Stack>
              <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 2 }}>
                <TextField label="Verein" sx={{ flex: 1, minWidth: 220 }} value={edit.performance.clubName} onChange={(e) => change({ clubName: e.target.value })} />
                <TextField select label="Kategorie" sx={{ flex: 2, minWidth: 320 }} value={edit.performance.categoryName} onChange={(e) => change({ categoryName: e.target.value })}>
                  {(plan?.categories ?? []).map((c) => (
                    <MenuItem key={c} value={c}>
                      {c}
                    </MenuItem>
                  ))}
                </TextField>
              </Stack>
              <TextField
                fullWidth
                sx={{ mt: 2 }}
                label="Bezeichnung des Starts"
                helperText={edit.judged ? 'Der Start ist gewertet, seine Bezeichnung lässt sich nicht mehr ändern.' : 'Eindeutig im Wettkampf. Leer: Kategorie und Name.'}
                disabled={edit.judged}
                value={edit.performance.performanceName}
                onChange={(e) => change({ performanceName: e.target.value })}
              />

              <Typography variant="subtitle2" sx={{ mt: 2 }}>
                Wertungsrichter
              </Typography>
              {edit.performance.judges.map((j, i) => (
                <Stack key={i} direction="row" gap={1} alignItems="center" sx={{ mt: 1 }}>
                  <TextField size="small" label="Gerät" sx={{ width: 90 }} value={j.judgeId} onChange={(e) => changeJudge(i, { judgeId: e.target.value })} />
                  <TextField size="small" label="Name" sx={{ flex: 1 }} value={j.judgeName} onChange={(e) => changeJudge(i, { judgeName: e.target.value })} />
                  <TextField size="small" label="Kriterium" sx={{ flex: 1 }} value={j.criteriaName} onChange={(e) => changeJudge(i, { criteriaName: e.target.value })} />
                  <IconButton aria-label="Wertungsrichter entfernen" onClick={() => change({ judges: edit.performance.judges.filter((_, k) => k !== i) })}>
                    <DeleteIcon />
                  </IconButton>
                </Stack>
              ))}
              <Button sx={{ mt: 1 }} onClick={() => change({ judges: [...edit.performance.judges, { judgeId: '', judgeName: '', criteriaName: edit.performance.judges[0]?.criteriaName ?? '' }] })}>
                Wertungsrichter hinzufügen
              </Button>

              {editResult && !editResult.applied && (
                <Box sx={{ mt: 2 }}>
                  <Preview preview={editResult.preview} />
                </Box>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setEdit(null)}>Abbrechen</Button>
              {editResult?.needsConfirmation && (
                <Button color="warning" variant="contained" onClick={() => save(true)}>
                  Wertungen löschen und speichern
                </Button>
              )}
              <Button variant="contained" onClick={() => save(false)}>
                Speichern
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={!!remove} onClose={() => setRemove(null)}>
        {remove && (
          <>
            <DialogTitle>Start entfernen?</DialogTitle>
            <DialogContent>
              <Typography>
                Slot {remove.slotNumber} · {remove.locationName} · {remove.performerName} ({remove.clubName})
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {remove.categoryName}
              </Typography>
              {removeResult && !removeResult.applied && (
                <Box sx={{ mt: 2 }}>
                  <Preview preview={removeResult.preview} />
                </Box>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setRemove(null)}>Abbrechen</Button>
              {removeResult?.needsConfirmation
                ? (
                <Button color="warning" variant="contained" onClick={() => removePerformance(true)}>
                  Mit Wertungen entfernen
                </Button>
                  )
                : (
                <Button color="error" variant="contained" onClick={() => removePerformance(false)}>
                  Entfernen
                </Button>
                  )}
            </DialogActions>
          </>
        )}
      </Dialog>
    </Container>
  )
}
