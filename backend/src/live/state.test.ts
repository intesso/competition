import { runCalculationEngine } from '../calculation/engine'
import { LiveCriteria, LivePerformanceContext, LiveSentPoint, LiveSlotContext } from './interfaces'
import {
  buildSlotView,
  calculateLive,
  collectContributions,
  CONNECTED_TIMEOUT_MS,
  effectiveState,
  isConnected,
  LiveDeviceState,
  liveKey,
  sanitizeSubCriteriaPoints,
  validateInput
} from './state'

const speed: LiveCriteria = {
  criteriaId: 'c-speed',
  criteriaName: 'speed',
  criteriaWeight: 100,
  counted: true,
  subCriteriaDefinition: {
    count: { subCriteriaName: 'count', subCriteriaWeight: 100, rangeStart: 0, rangeEnd: 700, step: 1, value: 0 },
    falseStart: { subCriteriaName: 'falseStart', subCriteriaWeight: -500, rangeStart: 0, rangeEnd: 4, step: 1, value: 0 }
  }
}

const performance: LivePerformanceContext = {
  performanceId: 'p1',
  performanceName: 'single-u15-advanced-speed-30sSingleRope-Anna',
  locationName: 'F1',
  performerName: 'Anna',
  performerNumber: 7,
  clubName: 'Club',
  categoryName: 'single-u15-advanced-speed-30sSingleRope',
  judgingRuleId: 'rule-speed',
  durationSeconds: 30,
  sectionSeconds: null,
  soundFile: 'track.mp3',
  soundStartSeconds: 9.21,
  disqualified: false,
  speed: true,
  judges: [
    { judgeId: 'J1', judgeName: 'One', criteriaName: 'speed' },
    { judgeId: 'J2', judgeName: 'Two', criteriaName: 'speed' },
    { judgeId: 'J3', judgeName: 'Three', criteriaName: 'speed' }
  ],
  criteria: { speed }
}

const slot: LiveSlotContext = { tournamentId: 't1', slotNumber: 5, performances: [performance] }

function points (count: number, falseStart = 0) {
  return sanitizeSubCriteriaPoints({ count: { value: count }, falseStart: { value: falseStart } }, speed) as NonNullable<ReturnType<typeof sanitizeSubCriteriaPoints>>
}

function device (status: LiveDeviceState['status'], count: number, falseStart = 0): LiveDeviceState {
  return { status, rev: `${status}-${count}`, judgeName: 'x', subCriteriaPoints: points(count, falseStart) }
}

function stored (count: number): LiveSentPoint {
  return { criteriaId: speed.criteriaId, judgeName: 'x', subCriteriaPoints: points(count), sent: '2026-11-29T10:00:00.000Z' }
}

const key = (judgeId: string) => liveKey('p1', judgeId, speed.criteriaId)

describe('effectiveState (what the speaker sees)', () => {
  test.each([
    // device, RawPoint stored, expected
    [undefined, false, 'open'],
    ['open', false, 'open'],
    ['started', false, 'started'], // pink: first inputs
    ['sent', true, 'sent'], // green
    ['changed', true, 'changed'], // orange: changed after submit
    ['error', false, 'error'],
    ['error', true, 'error'],
    // the device did not report (other device, server restart): the stored RawPoint decides
    [undefined, true, 'sent'],
    ['open', true, 'sent'],
    // device was reset and starts again although a RawPoint is stored
    ['started', true, 'changed'],
    // RawPoint was deleted on the server, the device still thinks it has sent: never green without a stored RawPoint
    ['sent', false, 'started'],
    ['changed', false, 'started']
  ] as [LiveDeviceState['status'] | undefined, boolean, string][])('device %s, stored %s -> %s', (deviceState, hasSent, expected) => {
    expect(effectiveState(deviceState, hasSent)).toBe(expected)
  })
})

describe('sanitizeSubCriteriaPoints', () => {
  test('takes values from the device, definition from the server', () => {
    const result = sanitizeSubCriteriaPoints({ count: { value: 88, subCriteriaWeight: 9999 }, hacked: { value: 1 } }, speed)
    expect(result?.count).toMatchObject({ value: 88, subCriteriaWeight: 100 })
    expect(result?.falseStart.value).toBe(0)
    expect(result).not.toHaveProperty('hacked')
  })
  test('rejects input without any usable value', () => {
    expect(sanitizeSubCriteriaPoints({ count: { value: 'x' } }, speed)).toBeNull()
    expect(sanitizeSubCriteriaPoints(null, speed)).toBeNull()
  })
})

test('isConnected: a device counts as connected until it has missed its queue polls for 10 seconds', () => {
  const now = 1000000
  expect(isConnected(undefined, now)).toBe(false)
  expect(isConnected(now - 3000, now)).toBe(true)
  expect(isConnected(now - CONNECTED_TIMEOUT_MS, now)).toBe(true)
  expect(isConnected(now - CONNECTED_TIMEOUT_MS - 1, now)).toBe(false)
})

test('validateInput', () => {
  const ok = { performanceId: 'p', judgeId: 'J1', criteriaId: 'c', status: 'started' as const, rev: '1', subCriteriaPoints: {} }
  expect(validateInput(ok)).toBeNull()
  expect(validateInput({ ...ok, status: 'done' as never })).toBe('unknown status')
  expect(validateInput({ ...ok, judgeId: '' })).toBe('judgeId missing')
})

describe('live calculation', () => {
  test('uses the real engine: same result as the official calculation for the same values', () => {
    const devices = new Map([[key('J1'), device('started', 100)], [key('J2'), device('started', 101, 1)], [key('J3'), device('started', 110)]])
    const live = calculateLive(collectContributions(performance, devices, new Map()))
    const official = runCalculationEngine({
      judgeCriteria: {
        speed: {
          criteriaName: 'speed',
          criteriaWeight: 100,
          judges: [100, 96, 110].map((count, i) => ({ judgeId: `J${i + 1}`, subCriteriaPoints: i === 1 ? points(101, 1) : points(count) }))
        }
      }
    }).body
    expect(live.points).toBe(official.calculatedCategoryPoints)
    // 96 (101 - 5 for the false start), 100, 110: highest value is more than 5 away and dropped -> ceil((96 + 100) / 2)
    expect(live.points).toBe(98)
    expect(live.criteria.speed.hint).toBe('d2>5')
    expect(live.criteria.speed.judges).toEqual([{ judgeId: 'J1', points: 100 }, { judgeId: 'J2', points: 96 }, { judgeId: 'J3', points: 110 }])
  })

  test('unsubmitted inputs win over the stored RawPoint, untouched devices do not count', () => {
    const devices = new Map([[key('J1'), device('changed', 90)], [key('J2'), device('open', 0)]])
    const sent = new Map([[key('J1'), stored(80)], [key('J3'), stored(91)]])
    const contributions = collectContributions(performance, devices, sent)
    expect(contributions.map(c => [c.judgeId, c.subCriteriaPoints.count.value])).toEqual([['J1', 90], ['J3', 91]])
    expect(calculateLive(contributions).points).toBe(91) // ceil(90.5)
  })

  test('no inputs: no points', () => {
    expect(calculateLive(collectContributions(performance, new Map(), new Map()))).toEqual({ points: null, criteria: {} })
  })
})

test('buildSlotView: one entry per planned judge, complete only when all are green', () => {
  const devices = new Map([[key('J1'), device('started', 12)], [key('J2'), device('sent', 50)], [key('J3'), device('changed', 51)]])
  const sent = new Map([[key('J2'), stored(50)], [key('J3'), stored(49)]])
  const calculate = (p: LivePerformanceContext) => calculateLive(collectContributions(p, devices, sent))
  const connected = (judgeId: string) => judgeId !== 'J3'
  const view = buildSlotView(slot, devices, sent, calculate, connected)
  expect(view.slotNumber).toBe(5)
  expect(view.judges.map(j => [j.judgeId, j.state, !!j.sent])).toEqual([['J1', 'started', false], ['J2', 'sent', true], ['J3', 'changed', true]])
  expect(view.judges.map(j => j.connected)).toEqual([true, true, false])
  expect(view.performances[0].complete).toBe(false)

  const allSent = new Map([[key('J1'), stored(50)], [key('J2'), stored(50)], [key('J3'), stored(50)]])
  const done = buildSlotView(slot, new Map(), allSent, (p) => calculateLive(collectContributions(p, new Map(), allSent)), connected)
  expect(done.performances[0]).toMatchObject({ complete: true, points: 50, locationName: 'F1', performerName: 'Anna' })
})
