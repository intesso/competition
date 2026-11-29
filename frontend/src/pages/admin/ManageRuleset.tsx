import { Alert, Box, Button, Container, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { DefinitionChange, DefinitionKind, DefinitionsPreview, ReportDefinitionsInfo, ReportDefinitionsPreview, Ruleset, RulesetTestRun } from '../../contexts/ApiContextInterface'
import { applyReportDefinitions } from '../../lib/reportDefinitions'
import { parseError } from '../../lib/common'

const FILES = ['JudgingRule.csv', 'Category.csv', 'Criteria.csv', 'Combination.csv']
const KINDS: Record<DefinitionKind, string> = {
  judgingRules: 'Wertungsregel',
  criteria: 'Kriterium',
  categories: 'Kategorie',
  combinations: 'Kombination',
  categoryWeights: 'Gewicht in Kombination'
}

function Changes ({ title, items }: { title: string, items: DefinitionChange[] }) {
  if (!items.length) return null
  return (
    <Box sx={{ mt: 1 }}>
      <Typography variant="subtitle2">{title}</Typography>
      {items.slice(0, 80).map((c, i) => (
        <Typography key={i} variant="body2">
          {KINDS[c.kind]} {c.name}
          {c.changes.length > 0 && `: ${c.changes.map((ch) => `${ch.field} ${ch.from || '–'} → ${ch.to || '–'}`).join('; ')}`}
        </Typography>
      ))}
      {items.length > 80 && <Typography variant="body2">… und {items.length - 80} weitere</Typography>}
    </Box>
  )
}

// The definitions of a ruleset (judging rules, criteria, categories, combinations), managed here instead of
// `npm run db:update` and a restart: read the csv files with a preview of what changes, export them again.
export function ManageRuleset () {
  const { listRulesets, previewDefinitions, applyDefinitions, getDefinitionsExportUrl, getReportDefinitions, getReportDefinitionsExportUrl, previewReportDefinitions, saveReportDefinitions, runRulesetTests, getRulesetTestTemplateUrl } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [rulesets, setRulesets] = useState([] as Ruleset[])
  const [rulesetId, setRulesetId] = useState('')
  // the csv files that were read, and what they would change
  const [files, setFiles] = useState(null as { names: string[], texts: string[] } | null)
  const [preview, setPreview] = useState(null as DefinitionsPreview | null)
  // the report definitions of the ruleset, and a JSON file of them that was read
  const [report, setReport] = useState(null as ReportDefinitionsInfo | null)
  const [reportFile, setReportFile] = useState(null as { name: string, definitions: unknown, preview: ReportDefinitionsPreview } | null)
  // the tests of a file and how they came out
  const [tests, setTests] = useState(null as { name: string, run: RulesetTestRun } | null)

  const fail = (err: unknown) => enqueueSnackbar(parseError(err), { variant: 'error' })

  useEffect(() => {
    listRulesets()
      .then((r) => {
        setRulesets(r)
        setRulesetId(r.find((x) => x.current)?.id ?? r[0]?.id ?? '')
      })
      .catch(fail)
  }, [])

  useEffect(() => {
    setFiles(null)
    setPreview(null)
    setReport(null)
    setReportFile(null)
    setTests(null)
    if (rulesetId) getReportDefinitions(rulesetId).then(setReport).catch(fail)
  }, [rulesetId])

  async function readReport (selected: File | undefined) {
    if (!selected) return
    try {
      let definitions: unknown
      try {
        definitions = JSON.parse((await selected.text()).replace(/^\uFEFF/, ''))
      } catch (err) {
        setReportFile({ name: selected.name, definitions: null, preview: { errors: ['Die Datei ist kein JSON.'], changes: [] } })
        return
      }
      setReportFile({ name: selected.name, definitions, preview: await previewReportDefinitions(rulesetId, definitions) })
    } catch (err) {
      fail(err)
    }
  }

  async function readTests (selected: File | undefined) {
    if (!selected) return
    try {
      setTests({ name: selected.name, run: await runRulesetTests(rulesetId, await selected.text()) })
    } catch (err) {
      fail(err)
    }
  }

  async function saveReport () {
    if (!reportFile) return
    try {
      const result = await saveReportDefinitions(rulesetId, reportFile.definitions)
      if (result.applied) {
        enqueueSnackbar('Ranglisten-Definition gespeichert', { variant: 'success' })
        setReportFile(null)
        const info = await getReportDefinitions(rulesetId)
        setReport(info)
        // this window shows the rankings with them at once, the others after loading the page again
        if (info && rulesets.find((r) => r.id === rulesetId)?.current) applyReportDefinitions(info.definitions)
      } else {
        setReportFile({ ...reportFile, preview: result.preview })
      }
    } catch (err) {
      fail(err)
    }
  }

  async function read (selected: FileList | null) {
    if (!selected || !selected.length) return
    try {
      const list = Array.from(selected)
      const texts = await Promise.all(list.map((f) => f.text()))
      setPreview(await previewDefinitions(rulesetId, texts))
      setFiles({ names: list.map((f) => f.name), texts })
    } catch (err) {
      fail(err)
    }
  }

  async function apply () {
    if (!files) return
    try {
      const result = await applyDefinitions(rulesetId, files.texts)
      if (result.applied) {
        enqueueSnackbar('Regelwerk übernommen', { variant: 'success' })
        setFiles(null)
        setPreview(null)
      } else {
        setPreview(result.preview)
        enqueueSnackbar('Das Regelwerk wurde nicht übernommen', { variant: 'warning' })
      }
    } catch (err) {
      fail(err)
    }
  }

  const nothingToDo = !!preview && preview.errors.length === 0 && preview.added.length === 0 && preview.changed.length === 0

  return (
    <Container maxWidth="lg">
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Regelwerk verwalten
      </Typography>

      <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 3 }}>
        <TextField select label="Regelwerk" sx={{ minWidth: 280 }} value={rulesetId} onChange={(e) => setRulesetId(e.target.value)}>
          {rulesets.map((r) => (
            <MenuItem key={r.id} value={r.id}>
              {r.rulesetName} · {r.rulesetVersion}
              {r.current ? ' (aktuell)' : ''}
            </MenuItem>
          ))}
        </TextField>
        {rulesetId && (
          <Button component="label" variant="contained">
            csv-Dateien einlesen
            <input
              type="file"
              hidden
              multiple
              accept=".csv,text/csv"
              onChange={(e) => {
                read(e.target.files)
                e.target.value = ''
              }}
            />
          </Button>
        )}
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        Eine oder mehrere der Dateien {FILES.join(', ')}. Sie werden an ihren Spalten erkannt. Zeilen werden anhand ihrer ID aktualisiert oder neu angelegt,
        gelöscht wird nichts. Die Änderungen gelten für alle Wettkämpfe dieser Version, sofort und ohne Neustart.
      </Typography>

      {rulesetId && (
        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center" sx={{ mt: 2 }}>
          <Typography variant="body2">Gespeicherten Stand exportieren:</Typography>
          {FILES.map((file) => (
            <Button key={file} size="small" variant="outlined" href={getDefinitionsExportUrl(rulesetId, file)}>
              {file}
            </Button>
          ))}
        </Stack>
      )}

      {files && preview && (
        <Box sx={{ mt: 3, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
          <Typography variant="h6">Vorschau: {files.names.join(', ')}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Noch ist nichts geändert. Übernommen wird alles oder nichts.
            {preview.files.length > 0 && ` Erkannt: ${preview.files.join(', ')}.`}
          </Typography>
          {preview.errors.length > 0 && (
            <Alert severity="error" sx={{ mb: 1 }}>
              <strong>Die Dateien können so nicht übernommen werden:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                {preview.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Alert>
          )}
          <Typography>
            <strong>{preview.added.length}</strong> neu · <strong>{preview.changed.length}</strong> geändert · {preview.unchanged} unverändert
          </Typography>
          <Changes title="Neu" items={preview.added} />
          <Changes title="Geändert" items={preview.changed} />
          {preview.notInFiles.length > 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {preview.notInFiles.length} gespeicherte Einträge stehen nicht in den Dateien und bleiben unverändert (z. B. {preview.notInFiles.slice(0, 3).map((n) => n.name).join(', ')}).
            </Typography>
          )}
          <Stack direction="row" gap={2} sx={{ mt: 2 }}>
            <Button variant="contained" color="success" disabled={preview.errors.length > 0 || nothingToDo} onClick={apply}>
              Übernehmen
            </Button>
            <Button onClick={() => { setFiles(null); setPreview(null) }}>
              Verwerfen
            </Button>
          </Stack>
        </Box>
      )}

      {rulesetId && (
        <Box sx={{ mt: 5 }}>
          <Typography variant="h5">Tests pro Kategorie</Typography>
          <Typography variant="body2" color="text.secondary">
            Testfälle als Datei (csv oder JSON): was die Wertungsrichter eingeben und was herauskommen muss. Sie laufen mit dem gespeicherten Regelwerk durch
            die Berechnung, gespeichert wird nichts. Die Vorlage enthält pro Kategorie einen Test ohne Erwartung: ausführen, die berechneten Werte von Hand
            prüfen und eintragen.
          </Typography>
          <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 2 }}>
            <Button variant="outlined" href={getRulesetTestTemplateUrl(rulesetId)}>
              Vorlage herunterladen (csv)
            </Button>
            <Button component="label" variant="contained">
              Tests ausführen
              <input
                type="file"
                hidden
                accept=".csv,.json,text/csv,application/json"
                onChange={(e) => {
                  readTests(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </Button>
          </Stack>
          {tests && (
            <Box sx={{ mt: 2, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
              <Typography variant="h6">{tests.name}</Typography>
              {tests.run.errors.length > 0 && (
                <Alert severity="error" sx={{ mb: 1 }}>
                  <ul style={{ margin: 0, paddingLeft: '18px' }}>
                    {tests.run.errors.slice(0, 30).map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </Alert>
              )}
              <Typography>
                <strong>{tests.run.passed}</strong> bestanden · <strong>{tests.run.failed}</strong> fehlgeschlagen · {tests.run.unchecked} ohne Erwartung
              </Typography>
              {tests.run.results
                .filter((r) => r.outcome !== 'passed')
                .slice(0, 200)
                .map((r, i) => (
                  <Typography key={i} variant="body2" color={r.outcome === 'failed' ? 'error.main' : 'text.primary'} sx={{ mt: 0.5 }}>
                    {r.outcome === 'failed' ? 'Fehlgeschlagen' : 'Ohne Erwartung'}: {r.name} ({r.categoryName}) – {r.problems.length > 0 ? r.problems.join('; ') : `berechnet: ${r.actual.categoryPoint} Punkte; ${Object.entries(r.actual.criteria).map(([name, value]) => `${name} ${value}`).join(', ')}`}
                  </Typography>
                ))}
            </Box>
          )}
        </Box>
      )}

      {rulesetId && report && (
        <Box sx={{ mt: 5, mb: 6 }}>
          <Typography variant="h5">Ranglisten-Definition</Typography>
          <Typography variant="body2" color="text.secondary">
            Titel und Namen von Kategorien, Kombinationen und Kriterien, die Reihenfolge der Spalten in den Ranglisten, die Reihenfolge bei gleichem
            Kombinationsrang und die gemischten Kategorien, als eine JSON-Datei. {report.stored ? 'Dieses Regelwerk hat eine eigene Definition.' : 'Dieses Regelwerk verwendet die im Programm eingebaute Definition.'}
          </Typography>
          <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 2 }}>
            <Button variant="outlined" href={getReportDefinitionsExportUrl(rulesetId)}>
              Als JSON herunterladen
            </Button>
            <Button component="label" variant="contained">
              JSON-Datei einlesen
              <input
                type="file"
                hidden
                accept=".json,application/json"
                onChange={(e) => {
                  readReport(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </Button>
          </Stack>
          {reportFile && (
            <Box sx={{ mt: 2, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
              <Typography variant="h6">Vorschau: {reportFile.name}</Typography>
              {reportFile.preview.errors.length > 0 && (
                <Alert severity="error" sx={{ mb: 1 }}>
                  <strong>Die Datei kann so nicht gespeichert werden:</strong>
                  <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                    {reportFile.preview.errors.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </Alert>
              )}
              {reportFile.preview.errors.length === 0 && reportFile.preview.changes.length === 0 && <Typography>Keine Unterschiede zur verwendeten Definition.</Typography>}
              {reportFile.preview.changes.map((c) => (
                <Typography key={c.part} variant="body2">
                  <strong>{c.part}</strong>: {c.added.length} neu, {c.changed.length} geändert, {c.removed.length} entfernt
                  {[...c.added, ...c.changed, ...c.removed].length > 0 && ` (${[...c.added, ...c.changed, ...c.removed].slice(0, 6).join(', ')}${[...c.added, ...c.changed, ...c.removed].length > 6 ? ' …' : ''})`}
                </Typography>
              ))}
              <Stack direction="row" gap={2} sx={{ mt: 2 }}>
                <Button variant="contained" color="success" disabled={reportFile.preview.errors.length > 0 || (report.stored && reportFile.preview.changes.length === 0)} onClick={saveReport}>
                  Speichern
                </Button>
                <Button onClick={() => setReportFile(null)}>Verwerfen</Button>
              </Stack>
            </Box>
          )}
        </Box>
      )}
    </Container>
  )
}
