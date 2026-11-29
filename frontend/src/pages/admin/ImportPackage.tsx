import { Alert, Box, Button, Checkbox, Container, FormControlLabel, Stack, Typography } from '@mui/material'
import { useSnackbar } from 'notistack'
import { ReactNode, useContext, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { PackageImportOptions, PackageImportPreview } from '../../contexts/ApiContextInterface'
import { parseError } from '../../lib/common'

function Line ({ label, children }: { label: string, children: ReactNode }) {
  return (
    <Typography variant="body2" sx={{ mt: 0.5 }}>
      <strong>{label}:</strong> {children}
    </Typography>
  )
}

// Reading an event package (the zip file of a competition, exported under /admin/plan): its ruleset, plan,
// record lists and displays, and when asked for its raw points and sound files. A preview tells what changes;
// the package is read completely or not at all.
export function ImportPackage () {
  const { previewEventPackage, importEventPackage } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [file, setFile] = useState(null as File | null)
  const [options, setOptions] = useState({ confirmJudgements: false, restoreRawPoints: false, restoreSound: false } as PackageImportOptions)
  const [preview, setPreview] = useState(null as PackageImportPreview | null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const fail = (err: unknown) => enqueueSnackbar(parseError(err), { variant: 'error' })

  async function show (selected: File | null, withOptions: PackageImportOptions) {
    if (!selected) return
    setBusy(true)
    try {
      setDone(false)
      setPreview(await previewEventPackage(selected, withOptions))
      setFile(selected)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  function change (values: Partial<PackageImportOptions>) {
    const next = { ...options, ...values }
    setOptions(next)
    if (values.confirmJudgements === undefined) show(file, next)
  }

  async function apply () {
    if (!file) return
    setBusy(true)
    try {
      const result = await importEventPackage(file, options)
      setPreview(result.preview)
      setDone(result.applied)
      enqueueSnackbar(result.applied ? 'Wettkampf-Paket eingelesen' : 'Das Paket wurde nicht eingelesen', { variant: result.applied ? 'success' : 'warning' })
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const losing = preview?.plan?.losingJudgements ?? []
  const definitions = preview?.definitions

  return (
    <Container maxWidth="lg">
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Wettkampf-Paket einlesen
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
        Die Zip-Datei eines Wettkampfs (Export unter «Turnier Plan verwalten»): Regelwerk mit Ranglisten-Definition, Wettkampf mit Plan, Rekordlisten und Anzeigen.
        Eingelesen wird alles oder nichts.
      </Typography>

      <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 2 }}>
        <Button component="label" variant="contained" disabled={busy}>
          Zip-Datei wählen
          <input
            type="file"
            hidden
            accept=".zip,application/zip"
            onChange={(e) => {
              show(e.target.files?.[0] ?? null, options)
              e.target.value = ''
            }}
          />
        </Button>
        <FormControlLabel control={<Checkbox checked={options.restoreRawPoints} onChange={(e) => change({ restoreRawPoints: e.target.checked })} />} label="Rohpunkte mitnehmen (Resultate werden neu gerechnet)" />
        <FormControlLabel control={<Checkbox checked={options.restoreSound} onChange={(e) => change({ restoreSound: e.target.checked })} />} label="Tondateien mitnehmen" />
      </Stack>

      {file && preview && (
        <Box sx={{ mt: 3, mb: 6, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
          <Typography variant="h6">
            {done ? 'Eingelesen' : 'Vorschau'}: {file.name}
          </Typography>
          {!done && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              Noch ist nichts geändert.
            </Typography>
          )}
          {preview.errors.length > 0 && (
            <Alert severity="error" sx={{ mb: 1 }}>
              <strong>Das Paket kann so nicht eingelesen werden:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                {preview.errors.slice(0, 30).map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Alert>
          )}
          {preview.warnings.length > 0 && (
            <Alert severity="warning" sx={{ mb: 1 }}>
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {preview.warnings.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Alert>
          )}
          {preview.tournament && (
            <Line label="Wettkampf">
              {preview.tournament.tournamentName} ({preview.tournament.exists ? 'besteht, wird aktualisiert' : 'neu'})
            </Line>
          )}
          {preview.ruleset && (
            <Line label="Regelwerk">
              {preview.ruleset.rulesetName} · {preview.ruleset.rulesetVersion} ({preview.ruleset.exists ? 'besteht' : 'neu'})
              {definitions && `: ${definitions.added.length} neu, ${definitions.changed.length} geändert, ${definitions.unchanged} unverändert`}
            </Line>
          )}
          {definitions && definitions.changed.slice(0, 20).map((c, i) => (
            <Typography key={i} variant="body2" sx={{ ml: 2 }}>
              {c.name}: {c.changes.map((ch) => `${ch.field} ${ch.from || '–'} → ${ch.to || '–'}`).join('; ')}
            </Typography>
          ))}
          {preview.reportDefinitions.length > 0 && (
            <Line label="Ranglisten-Definition">{preview.reportDefinitions.map((c) => `${c.part}: ${c.added.length} neu, ${c.changed.length} geändert, ${c.removed.length} entfernt`).join('; ')}</Line>
          )}
          {preview.tests && (
            <Line label="Tests des Pakets">
              {preview.tests.passed} bestanden, {preview.tests.failed} fehlgeschlagen, {preview.tests.unchecked} ohne Erwartung
            </Line>
          )}
          {preview.tests?.results.filter((r) => r.outcome === 'failed').slice(0, 20).map((r, i) => (
            <Typography key={i} variant="body2" color="error.main" sx={{ ml: 2 }}>
              {r.name}: {r.problems.join('; ')}
            </Typography>
          ))}
          {preview.plan && (
            <Line label="Plan">
              {preview.plan.added.length} Starts neu, {preview.plan.changed.length} geändert, {preview.plan.removed.length} entfernt, {preview.plan.unchanged} unverändert
            </Line>
          )}
          {preview.records.map((r) => (
            <Line key={r.recordListName} label={`Rekordliste ${r.recordListName}`}>
              {r.added} neu, {r.changed} geändert, {r.unchanged} unverändert
            </Line>
          ))}
          <Line label="Anzeigen">
            {preview.displays.displays} Anzeigen, {preview.displays.screens} Einstellungen pro Wertungsregel
          </Line>
          <Line label="Rohpunkte">
            {preview.rawPoints.inPackage} im Paket{options.restoreRawPoints ? `, ${preview.rawPoints.restored} ${done ? 'übernommen' : 'würden übernommen'}` : ', werden nicht übernommen'}
          </Line>
          <Line label="Tondateien">
            {preview.sound.inPackage} im Paket{options.restoreSound ? (done ? `, ${preview.sound.restored} geschrieben` : ', werden geschrieben') : ', werden nicht übernommen'}
          </Line>
          {losing.length > 0 && !done && (
            <Alert severity="warning" sx={{ mt: 1 }}>
              Diese Starts sind schon gewertet. Ihre Wertungen werden gelöscht: {losing.join(', ')}
            </Alert>
          )}
          {!done && (
            <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 2 }}>
              {losing.length > 0 && (
                <FormControlLabel control={<Checkbox checked={options.confirmJudgements} onChange={(e) => change({ confirmJudgements: e.target.checked })} />} label="Wertungen dieser Starts löschen" />
              )}
              <Button variant="contained" color="success" disabled={busy || preview.errors.length > 0 || (losing.length > 0 && !options.confirmJudgements)} onClick={apply}>
                Einlesen
              </Button>
              <Button onClick={() => { setFile(null); setPreview(null) }}>
                Verwerfen
              </Button>
            </Stack>
          )}
        </Box>
      )}
    </Container>
  )
}
