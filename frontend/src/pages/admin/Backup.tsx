import { Alert, Box, Button, Container, Link, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { useSnackbar } from 'notistack'
import { ReactNode, useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { SnapshotRun, SnapshotStatus } from '../../contexts/ApiContextInterface'
import { parseError } from '../../lib/common'

function Line ({ label, children }: { label: string, children: ReactNode }) {
  return (
    <Typography variant="body2" sx={{ mt: 0.5 }}>
      <strong>{label}:</strong> {children}
    </Typography>
  )
}

const time = (iso: string) => new Date(iso).toLocaleString('de-CH')
// why a snapshot was made, as the server tells it
const reason = (text: string) => (text === 'manual' ? 'von Hand' : text === 'download' ? 'Download' : text.replace(/^slot /, 'Slot '))
const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} kB`)

// what the spare computer did with the last snapshot
function SpareResult ({ run, onForce, busy }: { run: SnapshotRun, onForce: () => void, busy: boolean }) {
  if (run.spare === 'none') return null
  if (run.spare === 'ok') return <Alert severity="success" sx={{ mt: 1 }}>Der Ersatzrechner hat diese Sicherung übernommen.</Alert>
  if (run.spare === 'refused') {
    return (
      <Alert
        severity="error"
        sx={{ mt: 1 }}
        action={
          <Button color="inherit" size="small" disabled={busy} onClick={onForce}>
            Ersatzrechner überschreiben
          </Button>
        }
      >
        Der Ersatzrechner hat die Sicherung abgelehnt: auf ihm wurde seit seiner letzten Übernahme gearbeitet, er behält seine Daten. Ist das nicht gewollt, kann er überschrieben werden.
      </Alert>
    )
  }
  return (
    <Alert severity="error" sx={{ mt: 1 }}>
      Der Ersatzrechner hat die Sicherung nicht übernommen: {run.spareError}
    </Alert>
  )
}

// Snapshots: the whole database of this computer as one file. They are written to the snapshot folder and sent to
// the spare computer after every slot; here is where they go, how the last one went, and on a spare computer
// what it holds.
export function Backup () {
  const { getSnapshotStatus, createSnapshot, getSnapshotDownloadUrl, getSnapshotFileUrl, restoreSnapshot } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [status, setStatus] = useState(null as SnapshotStatus | null)
  const [busy, setBusy] = useState(false)

  const fail = (err: unknown) => enqueueSnackbar(parseError(err), { variant: 'error' })
  const load = () => getSnapshotStatus().then(setStatus).catch(fail)

  useEffect(() => {
    load()
    // a snapshot after a slot shows up without loading the page again
    const timer = setInterval(load, 15000)
    return () => clearInterval(timer)
  }, [])

  async function create (force: boolean) {
    if (force && !window.confirm('Alle Daten des Ersatzrechners werden durch den Stand dieses Rechners ersetzt, auch was dort seither erfasst wurde. Fortfahren?')) return
    setBusy(true)
    try {
      const run = await createSnapshot(force)
      const ok = !run.error && (run.spare === 'ok' || run.spare === 'none')
      enqueueSnackbar(ok ? 'Sicherung erstellt' : 'Die Sicherung ist nicht ganz gelungen', { variant: ok ? 'success' : 'warning' })
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
      load()
    }
  }

  async function restore (file: File | null) {
    if (!file) return
    if (!window.confirm(`Alle Daten dieses Rechners werden durch die Sicherung «${file.name}» ersetzt. Fortfahren?`)) return
    setBusy(true)
    try {
      const restored = await restoreSnapshot(file)
      enqueueSnackbar(`Sicherung eingespielt: ${reason(restored.reason)}, ${restored.rows} Zeilen`, { variant: 'success' })
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
      load()
    }
  }

  const last = status?.last
  const restored = status?.lastRestore

  return (
    <Container maxWidth="lg">
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Sicherung und Ersatzrechner
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
        Eine Sicherung ist die ganze Datenbank dieses Rechners als eine Datei: Plan, Queue, Wertungen, Resultate, Rekorde und Anzeigen aller Wettkämpfe.
        Sie wird nach jedem Slot geschrieben und an den Ersatzrechner geschickt. Tondateien sind nicht darin.
      </Typography>

      {status && (
        <>
          <Box sx={{ mt: 3, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
            <Typography variant="h6">Dieser Rechner ({status.source})</Typography>
            {status.directory
              ? <Line label="Sicherungsordner">{status.directory} (die letzten {status.keep} Sicherungen bleiben)</Line>
              : <Alert severity="warning" sx={{ mt: 1 }}>Kein Sicherungsordner eingerichtet (SNAPSHOT_DIR): Sicherungen werden nicht auf diesem Rechner abgelegt.</Alert>}
            {status.spare
              ? <Line label="Ersatzrechner">{status.spare}</Line>
              : <Alert severity="info" sx={{ mt: 1 }}>Kein Ersatzrechner eingerichtet (SPARE_SERVER): Sicherungen werden an keinen zweiten Rechner geschickt.</Alert>}
            {last
              ? (
                <>
                  <Line label="Letzte Sicherung">
                    {time(last.at)}, {reason(last.reason)}, {last.rows} Zeilen, {size(last.bytes)}
                    {last.file && <> · <Link href={getSnapshotFileUrl(last.file)}>{last.file}</Link></>}
                  </Line>
                  {last.error && <Alert severity="error" sx={{ mt: 1 }}>{last.error}</Alert>}
                  <SpareResult run={last} busy={busy} onForce={() => create(true)} />
                </>
                )
              : <Line label="Letzte Sicherung">seit dem Start des Programms noch keine</Line>}
            <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 2 }}>
              <Button variant="contained" disabled={busy} onClick={() => create(false)}>
                Jetzt sichern
              </Button>
              <Button variant="outlined" href={getSnapshotDownloadUrl()}>
                Sicherung herunterladen
              </Button>
            </Stack>
          </Box>

          <Box sx={{ mt: 3, p: 2, border: '1px dashed grey', borderRadius: 1 }}>
            <Typography variant="h6">Sicherung einspielen</Typography>
            {status.acceptsSnapshots
              ? (
                <>
                  <Typography variant="body2" color="text.secondary">
                    Dieser Rechner ist als Ersatzrechner gestartet (ACCEPT_SNAPSHOTS=true): eine Sicherung ersetzt alle seine Daten.
                  </Typography>
                  {restored
                    ? (
                      <Line label="Übernommener Stand">
                        {reason(restored.reason)}, gesichert {time(restored.snapshotCreatedAt)} auf {restored.source}, übernommen {time(restored.restoredAt)}
                      </Line>
                      )
                    : <Line label="Übernommener Stand">noch keine Sicherung übernommen</Line>}
                  {restored?.changedSince && (
                    <Alert severity="warning" sx={{ mt: 1 }}>
                      Seit der letzten Übernahme wurde auf diesem Rechner gearbeitet. Er nimmt keine Sicherungen des Hauptrechners mehr an und behält seine Daten,
                      ausser der Hauptrechner überschreibt ihn ausdrücklich oder eine Sicherung wird hier von Hand eingespielt.
                    </Alert>
                  )}
                  <Button component="label" variant="outlined" color="warning" disabled={busy} sx={{ mt: 2 }}>
                    Sicherungsdatei wählen und einspielen
                    <input
                      type="file"
                      hidden
                      accept=".zip,application/zip"
                      onChange={(e) => {
                        restore(e.target.files?.[0] ?? null)
                        e.target.value = ''
                      }}
                    />
                  </Button>
                </>
                )
              : (
                <Typography variant="body2" color="text.secondary">
                  Dieser Rechner nimmt keine Sicherungen an, seine Daten können nicht ersetzt werden. Ein Ersatzrechner wird mit ACCEPT_SNAPSHOTS=true gestartet.
                </Typography>
                )}
          </Box>

          {status.files.length > 0 && (
            <Box sx={{ mt: 3, mb: 6 }}>
              <Typography variant="h6">Sicherungen im Ordner</Typography>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Datei</TableCell>
                    <TableCell>Zeit</TableCell>
                    <TableCell align="right">Grösse</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {status.files.map((file) => (
                    <TableRow key={file.name}>
                      <TableCell>
                        <Link href={getSnapshotFileUrl(file.name)}>{file.name}</Link>
                      </TableCell>
                      <TableCell>{time(file.modifiedAt)}</TableCell>
                      <TableCell align="right">{size(file.bytes)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
        </>
      )}
    </Container>
  )
}
