import { useContext, useEffect, useRef } from 'react'
import { ApiContext } from '../contexts/ApiContext'
import { LiveJudgeInput, UiPositionSubCriteriaValue } from '../contexts/ApiContextInterface'
import { JudgeState, stateRevision } from '../lib/judgeState'

// at most one message per interval, always the newest state
const MIN_INTERVAL_MS = 200
const RETRY_MS = 3000

export interface LiveJudgeStateProps {
  // false while the values on screen are not (yet) the ones of this judgement, or in admin mode
  enabled: boolean
  tournamentId: string | null
  performanceId: string | null
  criteriaId: string | null
  judgeId: string
  judgeName: string
  state: JudgeState
  subCriteria: UiPositionSubCriteriaValue
  // revision the server reported for this judgement in the last queue poll (undefined: unknown)
  serverRev?: string | null
}

// Reports the current judgement of this device to the server while the judge is entering it:
// the whole current state (never single taps), so a lost message is repaired by the next one.
// The values stay in localStorage as before and SUBMIT stays the only thing that is stored on the server.
export function useLiveJudgeState (props: LiveJudgeStateProps) {
  const { sendJudgeState } = useContext(ApiContext)
  const sender = useRef({
    inflight: false,
    timer: undefined as number | undefined,
    lastAt: 0,
    next: null as { tournamentId: string, input: LiveJudgeInput } | null,
    posted: '' // `${performanceId}|${criteriaId}|${rev}` of the last state the server accepted
  })

  const { enabled, tournamentId, performanceId, criteriaId, judgeId, judgeName, state, subCriteria, serverRev } = props
  const values = Object.values(subCriteria || {})
    .filter((it) => it && it.subCriteriaName)
    .map((it) => ({ subCriteriaName: it.subCriteriaName, value: it.value }))
    .sort((a, b) => a.subCriteriaName.localeCompare(b.subCriteriaName))
  const ready = enabled && !!tournamentId && !!performanceId && !!criteriaId && !!judgeId && values.length > 0
  const rev = ready ? stateRevision(`${state}|${values.map((v) => `${v.subCriteriaName}:${v.value}`).join(',')}`) : ''

  function pump () {
    const s = sender.current
    if (s.inflight || s.timer !== undefined || !s.next) return
    const wait = Math.max(0, MIN_INTERVAL_MS - (Date.now() - s.lastAt))
    s.timer = window.setTimeout(async () => {
      s.timer = undefined
      const job = s.next
      s.next = null
      if (!job) return
      s.inflight = true
      s.lastAt = Date.now()
      try {
        await sendJudgeState(job.tournamentId, job.input)
        s.posted = `${job.input.performanceId}|${job.input.criteriaId}|${job.input.rev}`
      } catch (err) {
        // the live view is an extra: never disturb the judge. Try again later unless something newer is waiting.
        if (!s.next) {
          s.next = job
          s.lastAt = Date.now() + RETRY_MS - MIN_INTERVAL_MS
        }
      } finally {
        s.inflight = false
        pump()
      }
    }, wait)
  }

  useEffect(() => {
    if (!ready || !tournamentId || !performanceId || !criteriaId) return
    const s = sender.current
    const current = `${performanceId}|${criteriaId}|${rev}`
    const serverHasIt = serverRev === undefined || serverRev === rev
    if (s.posted === current && serverHasIt) return
    s.next = {
      tournamentId,
      input: {
        performanceId,
        criteriaId,
        judgeId,
        judgeName,
        status: state,
        rev,
        subCriteriaPoints: Object.fromEntries(values.map((v) => [v.subCriteriaName, v]))
      }
    }
    pump()
  }, [ready, rev, serverRev, tournamentId, performanceId, criteriaId, judgeId])

  useEffect(() => {
    return () => {
      if (sender.current.timer !== undefined) window.clearTimeout(sender.current.timer)
      sender.current.timer = undefined
    }
  }, [])
}
