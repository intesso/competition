import { Button, Container, Grid, Slider, Stack } from '@mui/material'
import { CSSProperties, useContext, useEffect, useRef, useState } from 'react'
import { useLocalStorage } from 'usehooks-ts'
import { ApiContext } from '../../contexts/ApiContext'
import {
  Criteria,
  Performance,
  RawPoint,
  SubCriteriaValue,
  SubCriteriaValueProps,
  TournamentPerson,
  UiPositionSubCriteriaValue
} from '../../contexts/ApiContextInterface'
import { DateTime } from 'luxon'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { useSnackbar } from 'notistack'
import { parseError } from '../../lib/common'
import { InputType, JudgingOutletContext } from './JudgingApp'
import { finishedToJudgeState, JUDGE_STATE_PINK } from '../../lib/judgeState'
import { useLiveJudgeState } from '../../hooks/useLiveJudgeState'

export interface RawPointInputProps {
  layout: string
}

const colHeight = 142

// One instance per judgement (judge + performance + criteria): when the queue moves to another slot,
// the screen starts again with the stored values of exactly that judgement, never with those of the previous one.
export function RawPointInput ({ layout }: RawPointInputProps) {
  const [searchParams] = useSearchParams()
  const judgeId = searchParams.get('judgeId') || searchParams.get('id')
  const key = `${judgeId}_${searchParams.get('performanceId')}_${searchParams.get('criteriaId')}`
  return <JudgementInput key={key} layout={layout} />
}

function hasValues (value: UiPositionSubCriteriaValue | null | undefined) {
  return !!value && Object.keys(value).length > 0
}

function readStoredValues (key: string): UiPositionSubCriteriaValue | null {
  try {
    const stored = window.localStorage.getItem(key)
    const parsed = stored ? JSON.parse(stored) : null
    return hasValues(parsed) ? parsed : null
  } catch (err) {
    return null
  }
}

function JudgementInput ({ layout }: RawPointInputProps) {
  const { getPerformance, getTournamentJudge, getCriteria, addRawPoint, getRawPointForJudge } =
    useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()

  const [searchParams] = useSearchParams()
  const judgeId = searchParams.get('judgeId') || searchParams.get('id')
  const judgeName = searchParams.get('judgeName')
  const tournamentId = searchParams.get('tournamentId')
  const tournamentJudgeId = searchParams.get('tournamentJudgeId')
  const admin = searchParams.get('admin')
  const [inputType] = useLocalStorage<InputType>(`${judgeId}-inputType`, 'button')
  const [tournamentJudge, setTournamentJudge] = useState(null as TournamentPerson | null)
  const performanceId = searchParams.get('performanceId')
  const [performance, setPerformance] = useState(null as Performance | null)
  const criteriaId = searchParams.get('criteriaId')
  // every judgement is kept on the device, so it can be shown and sent again when the queue goes back to its slot
  const subCriteriaKey = `subCriteria_${judgeId}_${performanceId}_${criteriaId}`
  const [subCriteria, setSubCriteria] = useLocalStorage<UiPositionSubCriteriaValue>(subCriteriaKey, {})
  const finishedKey = `finished_${judgeId}_${performanceId}_${criteriaId}`
  const [finished, setFinished] = useLocalStorage<string>(finishedKey, '')
  // true as soon as the values of this judgement are on screen (stored on the device or the start values of the criteria)
  const [loaded, setLoaded] = useState(() => readStoredValues(subCriteriaKey) !== null)
  // the page can be scrolled (small screens): a touch may then be the start of a scroll gesture
  const [scrollable, setScrollable] = useState(false)
  const outletContext = useOutletContext<JudgingOutletContext | undefined>()

  // The newest values, independent of rendering: several touches can arrive before the screen is drawn again.
  const valuesRef = useRef(subCriteria)
  valuesRef.current = subCriteria
  const finishedRef = useRef(finished)
  finishedRef.current = finished
  // button that was touched last (REMOVE takes one off there)
  const selectedRef = useRef('')
  // touches that counted, by pointer (to take a count back when the browser turns the touch into scrolling)
  const countedPointers = useRef(new Map<number, string>())

  useEffect(() => {
    let cancelled = false
    const fetchData = async () => {
      if (criteriaId && readStoredValues(subCriteriaKey) === null) {
        // nothing stored for this judgement yet: start values from the criteria definition
        const c = await getCriteria(criteriaId)
        if (c && !cancelled) {
          setValues(criteriaDefinitionToSubCriteria(c))
          setLoaded(true)
        }
      }
      // read rawpoints from server when admin
      if (admin && performanceId && judgeId && criteriaId) {
        const rawPoint = await getRawPointForJudge(performanceId, judgeId, criteriaId)
        if (!cancelled && rawPoint && rawPoint.subCriteriaPoints) {
          setValues(subCriteriaToUiPositionSubCriteria(rawPoint.subCriteriaPoints))
          setLoaded(true)
        }
      }
      if (tournamentId && performanceId) {
        const p = await getPerformance(tournamentId, performanceId)
        if (!cancelled) setPerformance(p)
      }
    }
    fetchData().catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const fetchData = async () => {
      if (performance && tournamentJudgeId) {
        setTournamentJudge(await getTournamentJudge(performance.tournamentId, tournamentJudgeId))
      }
    }
    fetchData().catch((err) => enqueueSnackbar(parseError(err), { variant: 'error' }))
  }, [performance])

  useEffect(() => {
    const check = () => {
      const page = document.scrollingElement || document.documentElement
      setScrollable(page.scrollHeight > page.clientHeight + 1)
    }
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [layout, inputType, loaded])

  function criteriaDefinitionToSubCriteria (c: Criteria) {
    return Object.entries(c.subCriteriaDefinition).reduce((memo, [, value]) => {
      memo[value.uiPosition] = { ...value, value: value.rangeStart }
      return memo
    }, {} as UiPositionSubCriteriaValue)
  }

  function subCriteriaToUiPositionSubCriteria (subCriteriaPoints: SubCriteriaValue) {
    return Object.entries(subCriteriaPoints).reduce((memo, [, value]) => {
      memo[value.uiPosition] = value
      return memo
    }, {} as UiPositionSubCriteriaValue)
  }

  // writes to localStorage right away, the screen follows
  function setValues (values: UiPositionSubCriteriaValue) {
    valuesRef.current = values
    setSubCriteria(values)
  }

  function setFinishedState (state: string) {
    finishedRef.current = state
    setFinished(state)
  }

  // first input: 'started' (pink), input after a successful submit: 'changes' (orange)
  function markChanged () {
    const current = finishedRef.current
    if (current === 'success') {
      setFinishedState('changes')
    } else if (!current) {
      setFinishedState('started')
    }
  }

  // +1 / -1 step on one button, within its range. Returns true if the value changed.
  function changeValue (uiPosition: string, direction: 1 | -1) {
    const item = valuesRef.current[uiPosition]
    if (!loaded || !item) return false
    if (direction === 1 ? item.value >= item.rangeEnd : item.value <= item.rangeStart) return false
    setValues({ ...valuesRef.current, [uiPosition]: { ...item, value: item.value + direction * item.step } })
    markChanged()
    return true
  }

  function updateValue (uiPosition: string, value: number) {
    const item = valuesRef.current[uiPosition]
    if (!loaded || !item) return
    selectedRef.current = uiPosition
    if (item.value === value) return
    setValues({ ...valuesRef.current, [uiPosition]: { ...item, value } })
    markChanged()
  }

  // A touch on a button. Counted when the finger touches down (not when it lifts): a finger that slides a little,
  // a second finger that is already down or a long press all still count.
  function handleTap (uiPosition: string, pointerId?: number) {
    selectedRef.current = uiPosition
    if (inputType !== 'button') return
    const counted = changeValue(uiPosition, 1)
    if (counted && pointerId !== undefined) {
      countedPointers.current.set(pointerId, uiPosition)
    }
  }

  function handleTapEnd (pointerId: number) {
    countedPointers.current.delete(pointerId)
  }

  // Only on pages that scroll (small screens): the browser took the touch over to scroll, so it was not an input.
  function handleTapCancelled (pointerId: number) {
    const uiPosition = countedPointers.current.get(pointerId)
    countedPointers.current.delete(pointerId)
    if (uiPosition && scrollable) {
      changeValue(uiPosition, -1)
    }
  }

  function handleRemove () {
    if (selectedRef.current) {
      changeValue(selectedRef.current, -1)
    }
  }

  function getJudgeId () {
    return judgeId || tournamentJudgeId || ''
  }

  function getJudgeName () {
    return judgeName || (tournamentJudge ? `${tournamentJudge?.firstName} ${tournamentJudge?.lastName}` : '')
  }

  async function handleSend () {
    const values = valuesRef.current
    if (!hasValues(values)) {
      enqueueSnackbar('Die Wertung ist noch nicht geladen', { variant: 'error' })
      return
    }
    if (performanceId && getJudgeId() && criteriaId) {
      const sentValues = JSON.stringify(values)
      const rawPoint: RawPoint = {
        performanceId,
        tournamentJudgeId: tournamentJudgeId || undefined,
        criteriaId,
        judgeId: getJudgeId(),
        judgeName: getJudgeName(),
        subCriteriaPoints: Object.entries(values).reduce((memo, [, value]) => {
          memo[value.subCriteriaName] = value
          return memo
        }, {} as SubCriteriaValue),
        timestamp: DateTime.now().toISO()
      }
      addRawPoint(rawPoint)
        .then(() => {
          // inputs made while the request was on its way are not part of what was sent
          setFinishedState(JSON.stringify(valuesRef.current) === sentValues ? 'success' : 'changes')
          enqueueSnackbar('Done', { variant: 'success', autoHideDuration: 5000 })
        })
        .catch((err) => {
          setFinishedState('error')
          enqueueSnackbar(parseError(err), { variant: 'error', autoHideDuration: 10000 })
        })
    } else {
      const msg = 'must provide performanceId && (id || tournamentJudgeId) && criteriaId'
      console.error(msg)
      enqueueSnackbar(msg, { variant: 'error' })
    }
  }

  // report the interim state to the server (queue dashboard, live display); not in admin mode,
  // where the values of the judge are only looked at
  const serverLive = outletContext?.live
  useLiveJudgeState({
    enabled: !admin && loaded,
    tournamentId,
    performanceId,
    criteriaId,
    judgeId: getJudgeId(),
    judgeName: getJudgeName(),
    state: finishedToJudgeState(finished),
    subCriteria,
    serverRev:
      serverLive && serverLive.performanceId === performanceId && serverLive.criteriaId === criteriaId
        ? serverLive.rev
        : undefined
  })

  function getSubmitButtonColor () {
    switch (finished) {
      case 'error':
        return 'error'
      case 'success':
        return 'success'
      case 'changes':
        return 'warning'
      default:
        return 'primary'
    }
  }

  const styledButton = {
    width: '100%',
    minHeight: `${colHeight}px`
  }

  // pink as soon as something is entered for this judgement, then the usual colors (green sent, orange changed, red error)
  function getSubmitButtonStyle () {
    return finished === 'started' ? { ...styledButton, backgroundColor: JUDGE_STATE_PINK, color: '#000000' } : styledButton
  }

  function inputButton (uiPosition: string, options: { cols?: number, rows?: number } = {}) {
    return (
      <InputButton
        uiPosition={uiPosition}
        cols={options.cols}
        minHeight={(options.rows || 1) * colHeight}
        item={loaded ? subCriteria[uiPosition] : undefined}
        inputType={inputType}
        // nothing to scroll: the whole touch belongs to the button
        touchAction={scrollable ? 'manipulation' : 'none'}
        onTap={handleTap}
        onTapEnd={handleTapEnd}
        onTapCancelled={handleTapCancelled}
        onValue={updateValue}
      />
    )
  }

  const actions = (
    <Grid item xs={12} sm={4}>
      <Stack sx={{ flexGrow: 1 }} direction={{ xs: 'row', sm: 'row' }} spacing={{ xs: 2, sm: 2, md: 2 }}>
        <Button
          style={{ ...styledButton, ...noTouchSideEffects, touchAction: scrollable ? 'manipulation' : 'none' }}
          variant="contained"
          color="secondary"
          onPointerDown={(event) => {
            if (isPrimaryPointer(event)) handleRemove()
          }}
          onClick={(event) => {
            // keyboard
            if (event.detail === 0) handleRemove()
          }}
          onContextMenu={(event) => event.preventDefault()}
        >
          REMOVE
        </Button>
        <Button style={getSubmitButtonStyle()} variant="contained" color={getSubmitButtonColor()} onClick={handleSend}>
          SUBMIT
        </Button>
      </Stack>
    </Grid>
  )

  const classes = {
    root: { marginTop: '0px' }
  }

  switch (layout) {
    case '3x2':
      return (
        <Container>
          <Grid container spacing={2} sx={classes.root}>
            {/* 1. row */}
            {inputButton('1', { rows: 2 })}
            {inputButton('2', { rows: 2 })}
            {inputButton('3', { rows: 2 })}

            {/* 2. row */}
            {inputButton('7')}
            {actions}
            {inputButton('9')}
          </Grid>
        </Container>
      )
    case '1-3x1':
      return (
        <Container>
          <Grid container spacing={2} sx={classes.root}>
            {/* 1. row */}
            {inputButton('1', { cols: 12, rows: 2 })}

            {/* 2. row */}
            {inputButton('2')}
            {actions}
            {inputButton('3')}
          </Grid>
        </Container>
      )
    case '3x3':
    default:
      return (
        <Container>
          <Grid container spacing={2} sx={classes.root}>
            {/* 1. row */}
            {inputButton('1')}
            {inputButton('2')}
            {inputButton('3')}

            {/* 2. row */}
            {inputButton('4')}
            {inputButton('5')}
            {inputButton('6')}

            {/* 3. row */}
            {inputButton('7')}
            {actions}
            {inputButton('9')}
          </Grid>
        </Container>
      )
  }
}

// no text selection, long-press menu or tap highlight on the input buttons
const noTouchSideEffects: CSSProperties = {
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
  WebkitTapHighlightColor: 'transparent'
}

function isPrimaryPointer (event: { pointerType: string, button: number }) {
  return event.pointerType !== 'mouse' || event.button === 0
}

interface InputButtonProps {
  uiPosition: string
  cols?: number
  minHeight: number
  item?: SubCriteriaValueProps
  inputType: InputType
  touchAction: 'none' | 'manipulation'
  onTap: (uiPosition: string, pointerId?: number) => void
  onTapEnd: (pointerId: number) => void
  onTapCancelled: (pointerId: number) => void
  onValue: (uiPosition: string, value: number) => void
}

// One input field of a layout. Defined outside of the screen component on purpose: the buttons stay in place
// while the values change (they are not rebuilt on every input).
function InputButton ({ uiPosition, cols = 4, minHeight, item, inputType, touchAction, onTap, onTapEnd, onTapCancelled, onValue }: InputButtonProps) {
  const disabled = !item || item.rangeEnd === 0
  const buttonStyle: CSSProperties = { width: '100%', minHeight: `${minHeight}px`, ...noTouchSideEffects }

  if (inputType === 'button') {
    return (
      <Grid item xs={12} sm={cols}>
        <Button
          className="raw-point-button"
          disabled={disabled}
          style={{ ...buttonStyle, touchAction }}
          variant="outlined"
          onPointerDown={(event) => {
            if (isPrimaryPointer(event)) onTap(uiPosition, event.pointerId)
          }}
          onPointerUp={(event) => onTapEnd(event.pointerId)}
          onPointerCancel={(event) => onTapCancelled(event.pointerId)}
          onClick={(event) => {
            // touches and mouse are counted on pointer down; a click without a pointer comes from the keyboard
            if (event.detail === 0) onTap(uiPosition)
          }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <Stack direction="column" justifyContent="space-between" alignItems="center" spacing={4}>
            <div style={{ fontSize: '1.4em', fontWeight: '700' }}>{item?.subCriteriaDescription}</div>
            <div style={{ fontSize: '1em' }}>
              {disabled ? '' : 'Anzahl '}
              {item?.value}
            </div>
          </Stack>
        </Button>
      </Grid>
    )
  }

  // slider: the button only selects the field (for REMOVE), the slider sets the value
  return (
    <Grid item xs={12} sm={cols}>
      <Button
        className="raw-point-button"
        disabled={disabled}
        style={buttonStyle}
        variant="outlined"
        onPointerDown={(event) => {
          if (isPrimaryPointer(event)) onTap(uiPosition)
        }}
        onClick={(event) => {
          if (event.detail === 0) onTap(uiPosition)
        }}
      >
        {item && (
          <Stack direction="column" justifyContent="space-between" alignItems="center" spacing={4} width="100%">
            <div style={{ fontSize: '1.4em', fontWeight: '700' }}>{item.subCriteriaDescription}</div>
            <ValueSlider item={item} onValue={(value) => onValue(uiPosition, value)} />
          </Stack>
        )}
      </Button>
    </Grid>
  )
}

function ValueSlider ({ item, onValue }: { item: SubCriteriaValueProps, onValue: (value: number) => void }) {
  // while dragging only the slider itself is drawn again; the value is taken over when the finger lifts
  const [dragValue, setDragValue] = useState(null as number | null)
  return (
    <Slider
      sx={{ width: '90%' }}
      aria-label="Value"
      value={dragValue ?? item.value}
      disableSwap={true}
      onChange={(event, newValue) => setDragValue(newValue as number)}
      onChangeCommitted={(event, newValue) => {
        event.preventDefault()
        event.stopPropagation()
        setDragValue(null)
        onValue(newValue as number)
      }}
      valueLabelDisplay="on"
      step={item.step}
      marks={item.step > 1}
      min={item.rangeStart}
      max={item.rangeEnd}
    />
  )
}
