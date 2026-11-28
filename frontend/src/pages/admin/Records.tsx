import { Box, Chip, Container, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { groupBy, sortBy } from 'lodash'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import { CompetitionRecord } from '../../contexts/ApiContextInterface'
import { parseError } from '../../lib/common'

const GROUP_ORDER = ['SHOW U12', 'SHOW U15', 'SHOW U21', 'SHOW Ü21', 'ERSO OPEN (mixed)', 'ERSO Female']

// All Swiss records: the current one per group, older ones (history) below it.
export function Records () {
  const { listRecords } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const [records, setRecords] = useState([] as CompetitionRecord[])

  useEffect(() => {
    listRecords().then(setRecords).catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }, [])

  const byName = groupBy(records, 'recordName')

  return (
    <Container>
      <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
        Schweizer-Rekorde
      </Typography>
      {Object.entries(byName).map(([recordName, rs]) => (
        <Box key={recordName} sx={{ mt: 3 }}>
          <Typography variant="h6">{recordName}</Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Kategorie</TableCell>
                <TableCell align="right">Sprünge</TableCell>
                <TableCell>Team</TableCell>
                <TableCell>Athlet:innen</TableCell>
                <TableCell>Anlass</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {sortBy(rs, r => GROUP_ORDER.indexOf(r.recordGroup), r => -r.recordValue).map(r => (
                <TableRow key={r.id} sx={{ opacity: r.current ? 1 : 0.55 }}>
                  <TableCell>
                    {r.recordGroup}
                    {r.recordCondition && <Typography variant="caption" display="block" color="text.secondary">{r.recordCondition}</Typography>}
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: r.current ? 700 : 400, fontVariantNumeric: 'tabular-nums' }}>
                    {r.recordValue}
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
    </Container>
  )
}
