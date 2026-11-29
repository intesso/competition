import {
  Box,
  Button,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  List,
  ListItem,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
  useTheme
} from '@mui/material'
import { useContext, useEffect, useState } from 'react'
import { ApiContext } from '../../contexts/ApiContext'
import {
  LiveSlotView,
  Tournament,
  TournamentPlanDetails,
  TournamentQueue,
  TournamentQueueMode,
  TournamentQueueStatus
} from '../../contexts/ApiContextInterface'
import { useSnackbar } from 'notistack'
import { compareNatural, parseError, toNumber } from '../../lib/common'
import { useInterval, useLocalStorage } from 'usehooks-ts'
import ArrowBackIosRounded from '@mui/icons-material/ArrowBackIosRounded'
import ArrowForwardIosRounded from '@mui/icons-material/ArrowForwardIosRounded'
import { sortBy } from 'lodash'
import { TournamentPlanItems } from '../../components/TournamentPlanItems'
import { NewRecordsPanel } from '../../components/NewRecordsPanel'
import { SlotSoundPanel } from '../../components/SlotSoundPanel'
import { SoundDeckProvider } from '../../components/SoundDeck'
import { JingleBoard } from '../../components/JingleBoard'
import { deviceId } from '../../lib/deviceId'
import { JudgeState, judgeStateColors, judgeStateLabels } from '../../lib/judgeState'
import { Link, useSearchParams } from 'react-router-dom'

export function TournamentQueueDashboard () {
  const {
    listTournaments,
    listTournamentPlan,
    moveQueueBackward,
    moveQueueForward,
    getSnapshotStatus,
    setTournamentQueue,
    setTournamentQueueMode,
    getTournamentQueue,
    serverBaseUrl
  } = useContext(ApiContext)
  const theme = useTheme()
  const { enqueueSnackbar } = useSnackbar()
  const [searchParams] = useSearchParams()
  const admin = searchParams.get('admin')
  const [tournaments, setTournaments] = useState([] as Tournament[])
  const [tournamentId, setTournamentId] = useLocalStorage('tournamentId', '')
  const [queue, storeQueue] = useState({} as TournamentQueue)
  const [judgeStatus, setJudgeStatus] = useState([] as TournamentQueueStatus[])
  const [slotNumber, setSlotNumber] = useState(-1)
  const [plan, setPlan] = useState([] as TournamentPlanDetails[])
  const [live, setLive] = useState(null as LiveSlotView | null)
  // how far the clock of the server is ahead of the clock of this device (ms), for the countdown of a run
  const [serverOffset, setServerOffset] = useState(0)
  // counts how often the connection to the server was opened (the sound that plays here is told again)
  const [connection, setConnection] = useState(0)
  // a sound desk is connected, but the sound is to be played on this device anyway
  const [soundHere, setSoundHere] = useState(false)
  // leaving the slot was asked for while not every judge has sent: wait for the confirmation
  const [pendingMove, setPendingMove] = useState(null as { slotNumber?: number } | null)

  // live states of the judge devices, pushed by the server (the polling below stays as fallback)
  useEffect(() => {
    setLive(null)
    if (!tournamentId || typeof EventSource === 'undefined') return
    const events = new EventSource(`${serverBaseUrl}/api/live/${tournamentId}/events?device=${deviceId}`)
    events.onopen = () => setConnection((count) => count + 1)
    events.onmessage = (event) => {
      try {
        const view = JSON.parse(event.data) as LiveSlotView
        if (view.serverTime) setServerOffset(view.serverTime - Date.now())
        setLive(view)
      } catch (err) {
        console.error(err)
      }
    }
    return () => events.close()
  }, [tournamentId])

  // open | started (pink) | sent (green) | changed (orange) | error (red)
  function getJudgeState (s: TournamentQueueStatus): JudgeState {
    // the pushed view is only valid for the slot it was built for
    const pushed = live && live.slotNumber === queue.slotNumber ? live.judges.find((j) => j.judgeId === s.judgeId) : undefined
    return pushed?.state || s.state || (s.sent ? 'sent' : 'open')
  }

  // false only if the server knows that the judge device does not reach it
  function isConnected (s: TournamentQueueStatus) {
    const pushed = live && live.slotNumber === queue.slotNumber ? live.judges.find((j) => j.judgeId === s.judgeId) : undefined
    return (pushed ? pushed.connected : s.connected) !== false
  }

  function getJudgeTitle (s: TournamentQueueStatus) {
    return `${judgeStateLabels[getJudgeState(s)]}${isConnected(s) ? '' : ', nicht verbunden'}`
  }

  // judges of the current slot whose judgement is not stored on the server (everything but green),
  // those who are entering or changing something first
  function getOpenJudges () {
    const untouched = (s: TournamentQueueStatus) => (getJudgeState(s) === 'open' ? 1 : 0)
    return [...(judgeStatus || [])]
      .filter((s) => s.judgeId && getJudgeState(s) !== 'sent')
      .sort((a, b) => untouched(a) - untouched(b) || compareNatural(a.judgeId, b.judgeId))
  }

  // poll for current queue judge status
  useInterval(
    () => {
      async function getCurrentQueue () {
        if (tournamentId) {
          return await getTournamentQueue(tournamentId)
        }
        return null
      }
      getCurrentQueue()
        .then((queue) => {
          if (queue) {
            // store the current queue status in another variable, to avaoid problems with moving the queue while polling the same item
            setJudgeStatus(queue.status ? queue.status : [])
          }
        })
        .catch((err) => {
          console.error(err)
          enqueueSnackbar(err.message, { variant: 'error' })
        })
    },
    // poll time in milliseconds or null to stop it
    3000
  )

  useEffect(() => {
    const fetchData = async () => {
      const t = await listTournaments()
      setTournaments(t)
    }
    fetchData().catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }, [])

  useEffect(() => {
    const fetchData = async () => {
      if (tournamentId) {
        await storeQueueAndSlotNumber(tournamentId)
        const p = await listTournamentPlan(tournamentId)
        setPlan(sortBy(p, 'slotNumber'))
      }
    }
    fetchData().catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }, [tournamentId])

  // Leaving a slot that was started (somebody has entered or sent something) while not every judge has sent
  // needs a confirmation. Untouched slots can be clicked through; nothing ever blocks (a device may be broken).
  function needsConfirmation () {
    const started = (judgeStatus || []).some((s) => s.judgeId && getJudgeState(s) !== 'open')
    return started && getOpenJudges().length > 0
  }

  function forward () {
    if (needsConfirmation()) {
      setPendingMove({})
    } else {
      moveForward()
    }
  }

  function jump (slotNumber: number) {
    if (slotNumber !== queue.slotNumber && needsConfirmation()) {
      setPendingMove({ slotNumber })
    } else {
      jumpToSlot(slotNumber)
    }
  }

  function confirmPendingMove () {
    const move = pendingMove
    setPendingMove(null)
    if (!move) return
    if (move.slotNumber !== undefined) {
      jumpToSlot(move.slotNumber)
    } else {
      moveForward()
    }
  }

  // After a slot the server makes a snapshot for the backup folder and the spare computer, in the background.
  // When that did not work the person at the queue has to know: nobody looks at the backup page during a competition.
  function checkSnapshot () {
    const moved = Date.now()
    let tries = 0
    const check = async () => {
      try {
        const status = await getSnapshotStatus()
        const last = status.last
        if (!last || new Date(last.at).getTime() < moved - 2000) {
          // not made yet (or none is set up)
          if (status.running && ++tries < 8) setTimeout(check, 5000)
          return
        }
        if (last.error) enqueueSnackbar(`Sicherung nach dem Slot: ${last.error}`, { variant: 'error' })
        else if (last.spare === 'refused') enqueueSnackbar('Der Ersatzrechner hat die Sicherung abgelehnt, weil auf ihm gearbeitet wurde. Siehe «Sicherung und Ersatzrechner».', { variant: 'error' })
        else if (last.spare === 'failed') enqueueSnackbar(`Der Ersatzrechner hat die Sicherung nicht übernommen: ${last.spareError}`, { variant: 'warning' })
      } catch (err) {
        // the queue goes on without it
      }
    }
    setTimeout(check, 4000)
  }

  async function moveForward () {
    await moveQueueForward(tournamentId)
    storeQueueAndSlotNumber(tournamentId)
    checkSnapshot()
  }

  async function backward () {
    await moveQueueBackward(tournamentId)
    storeQueueAndSlotNumber(tournamentId)
    checkSnapshot()
  }

  async function jumpToSlot (slotNumber: number) {
    await setTournamentQueue(tournamentId, slotNumber)
    storeQueueAndSlotNumber(tournamentId)
    checkSnapshot()
  }

  async function changeMode (mode: TournamentQueueMode) {
    const q = await setTournamentQueueMode(tournamentId, mode)
    if (q) {
      storeQueue({ ...queue, mode })
    }
  }

  async function storeQueueAndSlotNumber (tournamentId: string) {
    const q = await getTournamentQueue(tournamentId)
    storeQueue({ ...q })
    setSlotNumber(q.slotNumber)
    // set status as well for immediate feedback
    setJudgeStatus(q.status ? q.status : [])
  }

  function getTournamentName (tournamentId: string) {
    if (!tournaments) return ''
    return tournaments.find((t) => t.id === tournamentId)?.tournamentName || ''
  }

  const classes = {
    queueElements: { p: 2, border: '1px dashed grey', borderRadius: 1 }
  }

  // "not connected": a line from the top right to the bottom left across the element. It is drawn into the
  // background, so nothing moves when a device loses or gets back its connection.
  // read by screen readers, takes no room
  const visuallyHidden = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' } as const
  const struckThrough = {
    backgroundImage: 'linear-gradient(to bottom right, transparent calc(50% - 1px), currentColor calc(50% - 1px), currentColor calc(50% + 1px), transparent calc(50% + 1px))'
  }

  const modes = {
    normal: 'Normal',
    pause: 'Pause für Alle',
    reset: 'Zeige Reset Screen'
  }

  // a sound desk (/admin/sound on another notebook) is switched on: the sound plays there, unless asked otherwise
  const soundDesk = (live?.sound?.desks ?? 0) > 0

  return (
    <Container>
      <SoundDeckProvider
        tournamentId={tournamentId}
        remote={soundDesk && !soundHere}
        playback={live?.sound?.playback ?? null}
        serverOffset={serverOffset}
        connection={connection}
      >
      <form>
        <Typography variant={'h4'} sx={{ marginTop: '22px', textAlign: 'center' }}>
          Turnier Queue Dashboard
        </Typography>

        <FormControl fullWidth margin="normal">
          <InputLabel id="tournamentId">Wettkampf</InputLabel>
          <Select
            labelId="tournamentId"
            value={tournamentId}
            label="Wettkampf"
            onChange={(e) => setTournamentId(e.target.value)}
          >
            {tournaments.map((tournament) => (
              <MenuItem key={tournament.id} value={tournament.id}>
                {tournament.tournamentName}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <Stack
          sx={{ marginBottom: '10px' }}
          direction={{ xs: 'row', sm: 'row' }}
          spacing={{ xs: 1, sm: 2, md: 4 }}
          justifyContent="center"
          alignItems="center"
        >
          <Box component="span" sx={classes.queueElements} onClick={backward}>
            <List>
              <ListItem>
                <Button>
                  <ArrowBackIosRounded /> Zurück
                </Button>
              </ListItem>
            </List>
          </Box>
          <Box component="span" sx={{ ...classes.queueElements, borderColor: theme.palette.primary.main }}>
            <List>
              <ListItem>
                <TextField
                  label="Number"
                  type="number"
                  value={slotNumber}
                  inputProps={{ inputMode: 'numeric', pattern: '[0-9]*' }}
                  onChange={(e) => setSlotNumber(parseInt(e.target.value))}
                />
                <Button sx={{ marginLeft: '10px' }} onClick={() => jump(slotNumber)}>
                  Go
                </Button>
              </ListItem>
            </List>
          </Box>

          <Box component="span" sx={classes.queueElements} onClick={forward}>
            <List>
              <ListItem>
                <Button>
                  Vorwärts <ArrowForwardIosRounded />
                </Button>
              </ListItem>
            </List>
          </Box>
        </Stack>

        {admin &&
          <Box
            component="div"
            sx={{ ...classes.queueElements, marginBottom: '10px' }}
          >
            <h2>Modus</h2>
            <Stack
              sx={{ marginBottom: '10px' }}
              direction={{ xs: 'row', sm: 'row' }}
              spacing={{ xs: 1, sm: 2, md: 4 }}
              justifyContent="center"
              alignItems="center"
            >
              <div style={{
                display: 'flex',
                flexFlow: 'row wrap',
                justifyContent: 'center'
              }}>
              {Object.entries(modes)?.map(([mode, modeText], i) => (
                <Box
                  key={i}
                  component="span"
                  sx={{ textAlign: 'center', justifyItems: 'center', minWidth: '40px', padding: '5px', margin: '5px', whiteSpace: 'nowrap' }}
                  style={{
                    backgroundColor: mode === queue.mode ? theme.palette.success.main : theme.palette.primary.main,
                    color: theme.palette.primary.contrastText,
                    ...classes.queueElements
                  }}
                >
                  <div onClick={() => changeMode(mode as TournamentQueueMode)}>
                    {modeText}
                  </div>

                </Box>
              ))}
              </div>

            </Stack>
          </Box>
        }

        {tournamentId && queue.slotNumber !== undefined && (
          <SlotSoundPanel
            tournamentId={tournamentId}
            slotNumber={queue.slotNumber}
            run={live && live.slotNumber === queue.slotNumber ? live.run : null}
            serverOffset={serverOffset}
            note={
              soundDesk
                ? (
                <span style={{ fontSize: '0.9em' }}>
                  {soundHere ? 'Ton-Pult verbunden, der Ton läuft trotzdem auf diesem Gerät.' : 'Ton-Pult verbunden: der Ton läuft dort.'}
                  <Button size="small" sx={{ marginLeft: '6px' }} onClick={() => setSoundHere(!soundHere)}>
                    {soundHere ? 'Am Ton-Pult abspielen' : 'Hier abspielen'}
                  </Button>
                </span>
                  )
                : undefined
            }
          />
        )}

        <Box
          component="div"
          sx={{ ...classes.queueElements, marginBottom: '10px', borderColor: theme.palette.primary.main }}
        >
          <h2>Aktuell</h2>
          <Stack
            sx={{ marginBottom: '10px' }}
            direction={{ xs: 'row', sm: 'row' }}
            spacing={{ xs: 1, sm: 2, md: 4 }}
            justifyContent="center"
            alignItems="center"
          >
            <div style={{
              display: 'flex',
              flexFlow: 'row wrap',
              justifyContent: 'center'
            }}>
            {judgeStatus && judgeStatus.sort((a, b) => compareNatural(a.judgeId, b.judgeId)).map((s, i) => (
              <Box
                key={i}
                component="span"
                sx={{ textAlign: 'center', justifyItems: 'center', minWidth: '40px', padding: '5px', margin: '5px', whiteSpace: 'nowrap' }}
                style={{
                  ...judgeStateColors(getJudgeState(s), theme.palette),
                  ...classes.queueElements,
                  ...(isConnected(s) ? {} : struckThrough),
                  opacity: isConnected(s) ? 1 : 0.5
                }}
                title={getJudgeTitle(s)}
              >
                {!isConnected(s) && <span style={visuallyHidden}>nicht verbunden: </span>}
                {admin
                  ? (
                  <Link
                    target={'_blank'}
                    to={`/judging/start?tournamentName=${getTournamentName(tournamentId)}&id=${s.judgeId}&admin=true`}
                    style={{ color: 'inherit', textDecoration: 'none' }}
                  >
                    {s.judgeId} {s.criteriaName}
                  </Link>
                    )
                  : (
                  <>{s.judgeId}</>
                    )}
              </Box>
            ))}
            </div>

          </Stack>
          <Stack direction="row" flexWrap="wrap" justifyContent="center" gap={2} sx={{ marginBottom: '10px', fontSize: '0.8em' }}>
            {(Object.keys(judgeStateLabels) as JudgeState[]).map((state) => (
              <span key={state} style={{ whiteSpace: 'nowrap' }}>
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-block',
                    width: '0.9em',
                    height: '0.9em',
                    borderRadius: '2px',
                    marginRight: '5px',
                    verticalAlign: 'middle',
                    backgroundColor: judgeStateColors(state, theme.palette).backgroundColor
                  }}
                />
                {judgeStateLabels[state]}
              </span>
            ))}
            <span style={{ whiteSpace: 'nowrap' }}>
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  width: '0.9em',
                  height: '0.9em',
                  borderRadius: '2px',
                  marginRight: '5px',
                  verticalAlign: 'middle',
                  border: '1px solid currentColor',
                  boxSizing: 'border-box',
                  opacity: 0.6,
                  ...struckThrough
                }}
              />
              nicht verbunden
            </span>
          </Stack>
          <TournamentPlanItems items={plan.filter((p) => p.slotNumber === queue.slotNumber)} />
        </Box>

        {tournamentId && queue.slotNumber !== undefined && (
          <NewRecordsPanel
            tournamentId={tournamentId}
            slotNumber={queue.slotNumber}
            all={!!admin}
            celebration={live?.celebration ?? null}
            celebrated={live?.celebrated}
            serverOffset={serverOffset}
          />
        )}

        {tournamentId && <JingleBoard open={false} />}

        <Box component="div" sx={{ ...classes.queueElements, marginBottom: '10px' }}>
          <h2>Nächste</h2>
          <TournamentPlanItems
            items={plan.filter((p) => toNumber(p.slotNumber) >= queue.slotNumber + 1 && toNumber(p.slotNumber) <= queue.slotNumber + 5)}
          />
        </Box>
      </form>

      <Dialog open={pendingMove !== null} onClose={() => setPendingMove(null)}>
        <DialogTitle>Noch nicht alle haben gesendet</DialogTitle>
        <DialogContent>
          <table>
            <tbody>
              {getOpenJudges().map((s) => (
                <tr key={s.judgeId}>
                  <td style={{ paddingRight: '10px' }}>
                    <span
                      aria-hidden="true"
                      style={{
                        display: 'inline-block',
                        width: '0.9em',
                        height: '0.9em',
                        borderRadius: '2px',
                        verticalAlign: 'middle',
                        backgroundColor: judgeStateColors(getJudgeState(s), theme.palette).backgroundColor
                      }}
                    />
                  </td>
                  <td style={{ paddingRight: '14px', fontWeight: 700 }}>{s.judgeId}</td>
                  <td style={{ paddingRight: '14px' }}>{s.judgeName}</td>
                  <td>{getJudgeTitle(s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" autoFocus onClick={() => setPendingMove(null)}>
            Im Slot bleiben
          </Button>
          <Button color="warning" onClick={confirmPendingMove}>
            Trotzdem {pendingMove?.slotNumber !== undefined ? `zu Slot ${pendingMove.slotNumber}` : 'weiter'}
          </Button>
        </DialogActions>
      </Dialog>
      </SoundDeckProvider>
    </Container>
  )
}
