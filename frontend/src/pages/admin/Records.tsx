import { Box, Button, Chip, Container, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { groupBy, sortBy } from 'lodash'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { CompetitionRecord, Organisation, RecordList } from '../../contexts/ApiContextInterface'
import { parseError } from '../../lib/common'

// All records, per record list (e.g. the Swiss records, the records of a cup): the current one per group,
// older ones (history) below it. A list has a name, the label of one record of it ("Schweizer Rekord", shown where
// a new record is announced) and the organisation it belongs to.
export function Records () {
  const { listRecords, listRecordLists, updateRecordList, listOrganisations } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [records, setRecords] = useState([] as CompetitionRecord[])
  const [lists, setLists] = useState([] as RecordList[])
  const [organisations, setOrganisations] = useState([] as Organisation[])

  async function load () {
    try {
      const [r, l, o] = await Promise.all([listRecords(), listRecordLists(), listOrganisations()])
      setRecords(r)
      setLists(l)
      setOrganisations(o)
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }
  useEffect(() => {
    load()
  }, [])

  async function save (list: RecordList) {
    try {
      await updateRecordList(list.id, { recordListName: list.recordListName, recordLabel: list.recordLabel, organiserId: list.organiserId })
      enqueueSnackbar('Rekordliste gespeichert', { variant: 'success' })
      await load()
    } catch (err) {
      enqueueSnackbar(parseError(err), { variant: 'error' })
    }
  }

  function change (id: string, values: Partial<RecordList>) {
    setLists(lists.map((l) => (l.id === id ? { ...l, ...values } : l)))
  }

  // records without a list (a database that was not updated) are shown as one group without settings
  const shown: (RecordList | null)[] = [...lists, ...(records.some((r) => !r.recordListId) ? [null] : [])]

  return (
    <Container>
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Rekorde
      </Typography>
      {shown.length === 0 && (
        <Typography sx={{ mt: 3, textAlign: 'center' }} color="text.secondary">
          Es sind keine Rekorde geladen.
        </Typography>
      )}
      {shown.map((list) => {
        const ofList = records.filter((r) => (r.recordListId ?? null) === (list?.id ?? null))
        return (
          <Box key={list?.id ?? 'none'} sx={{ mt: 4 }}>
            <Typography variant="h5">{list ? list.recordListName : 'Ohne Liste'}</Typography>
            {list && (
              <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center" sx={{ mt: 1 }}>
                <TextField size="small" label="Name der Liste" value={list.recordListName} onChange={(e) => change(list.id, { recordListName: e.target.value })} />
                <TextField
                  size="small"
                  label="Bezeichnung eines Rekords"
                  helperText={`Anzeige: «Neuer ${list.recordLabel}»`}
                  value={list.recordLabel}
                  onChange={(e) => change(list.id, { recordLabel: e.target.value })}
                />
                <TextField
                  select
                  size="small"
                  label="Veranstalter"
                  sx={{ minWidth: 220 }}
                  value={list.organiserId ?? ''}
                  onChange={(e) => change(list.id, { organiserId: e.target.value || null })}
                >
                  <MenuItem value="">gilt für alle Wettkämpfe</MenuItem>
                  {organisations.map((o) => (
                    <MenuItem key={o.id} value={o.id}>
                      {o.organisationName}
                    </MenuItem>
                  ))}
                </TextField>
                <Button variant="outlined" onClick={() => save(list)}>
                  Speichern
                </Button>
              </Stack>
            )}
            {Object.entries(groupBy(ofList, 'recordName')).map(([recordName, rs]) => (
              <Box key={recordName} sx={{ mt: 3 }}>
                <Typography variant="h6">{recordName}</Typography>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Kategorie</TableCell>
                      <TableCell align="right">Wert</TableCell>
                      <TableCell>Team</TableCell>
                      <TableCell>Athlet:innen</TableCell>
                      <TableCell>Anlass</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {sortBy(rs, (r) => r.recordGroup, (r) => -r.recordValue).map((r) => (
                      <TableRow key={r.id} sx={{ opacity: r.current ? 1 : 0.55 }}>
                        <TableCell>
                          {r.recordGroup}
                          {r.recordCondition && (
                            <Typography variant="caption" display="block" color="text.secondary">
                              {r.recordCondition}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: r.current ? 700 : 400, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          {r.recordValue} {r.recordUnit}
                        </TableCell>
                        <TableCell>
                          {r.teamName} {r.clubName && `(${r.clubName})`}
                          {r.performanceId && <Chip size="small" color="success" label="neu im System" sx={{ ml: 1 }} />}
                          {!r.current && <Chip size="small" label="überboten" sx={{ ml: 1 }} />}
                        </TableCell>
                        <TableCell>{r.athletes}</TableCell>
                        <TableCell>{r.eventName}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            ))}
          </Box>
        )
      })}
    </Container>
  )
}
