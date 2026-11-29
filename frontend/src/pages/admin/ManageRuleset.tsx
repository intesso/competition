import { Alert, Box, Button, Container, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { DefinitionChange, DefinitionKind, DefinitionsPreview, Ruleset } from '../../contexts/ApiContextInterface'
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
  const { listRulesets, previewDefinitions, applyDefinitions, getDefinitionsExportUrl } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [rulesets, setRulesets] = useState([] as Ruleset[])
  const [rulesetId, setRulesetId] = useState('')
  // the csv files that were read, and what they would change
  const [files, setFiles] = useState(null as { names: string[], texts: string[] } | null)
  const [preview, setPreview] = useState(null as DefinitionsPreview | null)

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
  }, [rulesetId])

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
        <Box sx={{ mt: 3, mb: 6, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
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
    </Container>
  )
}
