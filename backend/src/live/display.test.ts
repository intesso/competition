import { LiveCriteriaView, LiveDisplayConfig, LivePerformanceView, LiveSlotView } from './interfaces'
import { PACE_BUCKET_MS, PaceTracker, median } from './pace'
import { allowedScreens, defaultScreen, resolveScreen } from './screens'
import { buildDisplayView as build, normalizeDisplays } from './state'

// screens as they are without any setup: live scores for counted disciplines, nothing for the others
const byDefault = (p: LivePerformanceView) => resolveScreen(undefined, p.speed)
const buildDisplayView = (slot: LiveSlotView, pace: { [id: string]: number[] }, displays: LiveDisplayConfig[], key: string, screenOf = byDefault) =>
  build(slot, pace, displays, key, screenOf)

function criteria (points: number | null, hint: string, judges: number[]): LiveCriteriaView {
  return { points, raw: points, hint, error: hint === 'error' ? 'too far apart' : null, judges: judges.map((p, i) => ({ judgeId: `J${i + 1}`, points: p })) }
}

function performance (locationName: string, points: number | null, options: Partial<LivePerformanceView> & { hint?: string, judges?: number[] } = {}): LivePerformanceView {
  const { hint = 'withinBandwidth', judges = points === null ? [] : [points, points, points], ...rest } = options
  return {
    performanceId: `p-${locationName}`,
    performanceName: `speed-${locationName}`,
    locationName,
    performerName: `Skipper ${locationName}`,
    performerNumber: 1,
    clubName: 'Club',
    categoryName: 'single-u15-advanced-speed-30sSingleRope',
    judgingRuleId: 'rule-speed',
    durationSeconds: 30,
    sectionSeconds: null,
    soundFile: 'track.mp3',
    soundStartSeconds: 9.21,
    disqualified: false,
    speed: true,
    complete: false,
    points,
    criteria: judges.length ? { speed: criteria(points, hint, judges) } : {},
    ...rest
  }
}

function slot (performances: LivePerformanceView[]): LiveSlotView {
  return { tournamentId: 't1', slotNumber: 3, run: null, sound: { desks: 0, playback: null, command: null }, celebration: null, celebrated: [], judges: [], performances }
}

const twoDisplays: LiveDisplayConfig[] = [
  { displayKey: '1', displayName: 'Beamer links', locations: ['F1', 'F2'] },
  { displayKey: '2', displayName: 'Beamer rechts', locations: ['F4', 'F3'] }
]

describe('public display view', () => {
  const view = slot([performance('F1', 80), performance('F2', 95), performance('F3', 95), performance('F4', null)])

  test('a display shows its fields in its order, nothing about single judges', () => {
    const left = buildDisplayView(view, {}, twoDisplays, '1')
    expect(left.tiles.map(t => t.locationName)).toEqual(['F1', 'F2'])
    expect(left).toMatchObject({ displayName: 'Beamer links', configured: true, paceBucketSeconds: 2 })
    const right = buildDisplayView(view, {}, twoDisplays, '2')
    expect(right.tiles.map(t => t.locationName)).toEqual(['F4', 'F3'])
    expect(JSON.stringify(left)).not.toMatch(/judge/i)
  })

  test('place and share are counted over the whole slot, also across displays', () => {
    const left = buildDisplayView(view, {}, twoDisplays, '1')
    const right = buildDisplayView(view, {}, twoDisplays, '2')
    // F2 and F3 share the first place, F1 is third
    expect(left.tiles.map(t => [t.score, t.rank])).toEqual([[80, 3], [95, 1]])
    expect(right.tiles.map(t => [t.score, t.rank, t.status])).toEqual([[null, null, 'waiting'], [95, 1, 'live']])
    expect(left.tiles[0].share).toBeCloseTo(80 / 95)
    expect(left.tiles[1].share).toBe(1)
  })

  test('a display that is not set up shows all fields', () => {
    const all = buildDisplayView(view, {}, twoDisplays, 'all')
    expect(all.configured).toBe(false)
    expect(all.tiles.map(t => t.locationName)).toEqual(['F1', 'F2', 'F3', 'F4'])
  })

  test('status: live, result, review; counts too far apart never show as 0', () => {
    const v = slot([
      performance('F1', 90, { complete: true }),
      // one judge is behind during the run: the engine has no result (0), the display shows the middle count
      performance('F2', 0, { hint: 'error', judges: [40, 52, 60] }),
      // all submitted but too far apart: the judges have to sort it out
      performance('F3', 0, { hint: 'error', judges: [40, 52, 60], complete: true })
    ])
    const tiles = buildDisplayView(v, {}, [], 'all').tiles
    expect(tiles.map(t => [t.status, t.score])).toEqual([['result', 90], ['live', 52], ['review', null]])
  })

  test('judging rules without a screen do not appear (default for everything that is not counted)', () => {
    const v = slot([performance('F1', 7.4, { speed: false, judgingRuleId: 'rule-freestyle' }), performance('F2', 80)])
    expect(buildDisplayView(v, {}, [], 'all').tiles.map(t => [t.locationName, t.screen])).toEqual([['F2', 'speed']])
  })
})

describe('screens per judging rule', () => {
  const freestyle = (points: number | null, complete: boolean, judges: number[], location = 'F1') =>
    performance(location, points, { speed: false, judgingRuleId: 'rule-freestyle', complete, judges, hint: 'average' })
  const screenOf = (screen: string) => (p: LivePerformanceView) => resolveScreen(p.judgingRuleId === 'rule-freestyle' ? screen : undefined, p.speed)

  test('total: the score appears only when every judge has submitted, never a partial one', () => {
    const judging = buildDisplayView(slot([freestyle(5.1, false, [5.1])]), {}, [], 'all', screenOf('total')).tiles[0]
    expect(judging).toMatchObject({ screen: 'total', score: null, status: 'live', rank: null, share: 0, pace: [] })
    const done = buildDisplayView(slot([freestyle(7.4, true, [7, 7.8])]), {}, [], 'all', screenOf('total')).tiles[0]
    expect(done).toMatchObject({ screen: 'total', score: 7.4, status: 'result' })
    const waiting = buildDisplayView(slot([freestyle(null, false, [])]), {}, [], 'all', screenOf('total')).tiles[0]
    expect(waiting).toMatchObject({ score: null, status: 'waiting' })
  })

  test('info: who is on the field, no points', () => {
    const tile = buildDisplayView(slot([freestyle(7.4, true, [7, 7.8])]), {}, [], 'all', screenOf('info')).tiles[0]
    expect(tile).toMatchObject({ screen: 'info', score: null, rank: null })
  })

  test('a slot can mix screens; only speed performances are ranked against each other', () => {
    const v = slot([performance('F1', 90), freestyle(99, true, [99], 'F2'), performance('F3', 80)])
    const tiles = buildDisplayView(v, {}, [], 'all', screenOf('total')).tiles
    expect(tiles.map(t => [t.screen, t.score, t.rank])).toEqual([['speed', 90, 1], ['total', 99, null], ['speed', 80, 2]])
  })

  test('which screens can be chosen for a judging rule, and what applies without a setting', () => {
    expect(allowedScreens(true).map(s => s.key)).toEqual(['speed', 'total', 'info', 'none'])
    expect(allowedScreens(false).map(s => s.key)).toEqual(['total', 'info', 'none'])
    expect(defaultScreen(true)).toBe('speed')
    expect(defaultScreen(false)).toBe('none')
    // a setting that does not fit the rule (speed screen for a freestyle) falls back to the default
    expect(resolveScreen('speed', false)).toBe('none')
    expect(resolveScreen('total', false)).toBe('total')
    expect(resolveScreen('unknown', true)).toBe('speed')
  })
})

describe('normalizeDisplays', () => {
  test('cleans up and validates', () => {
    expect(normalizeDisplays([{ displayKey: ' 1 ', displayName: '', locations: ['F1', 'F1', 'F2'] }])).toEqual([{ displayKey: '1', displayName: 'Anzeige 1', locations: ['F1', 'F2'] }])
    expect(() => normalizeDisplays([{ displayKey: '1' }, { displayKey: '1' }])).toThrow('used twice')
    expect(() => normalizeDisplays([{ displayKey: 'a b' }])).toThrow('may only contain')
    expect(() => normalizeDisplays([{ displayKey: 'all' }])).toThrow('reserved')
    expect(() => normalizeDisplays('x')).toThrow('must be a list')
  })
})

describe('tempo (pace)', () => {
  const t0 = 1000000
  const at = (seconds: number) => t0 + seconds * 1000

  test('median', () => {
    expect(median([])).toBe(0)
    expect(median([3, 1, 2])).toBe(2)
    expect(median([10, 20])).toBe(15)
  })

  test('jumps per bucket since the first count, aligned for all performances of the slot', () => {
    const pace = new PaceTracker()
    pace.record('run', 'a', 0, at(0)) // nothing counted yet: no run
    expect(pace.series('run', ['a'])).toEqual({ a: [] })
    pace.record('run', 'a', 1, at(10)) // run starts here
    pace.record('run', 'a', 8, at(11.9))
    pace.record('run', 'b', 6, at(11))
    pace.record('run', 'a', 15, at(12.5))
    pace.record('run', 'a', 21, at(15)) // nothing for a in bucket 2
    pace.record('run', 'b', 20, at(17))
    expect(PACE_BUCKET_MS).toBe(2000)
    expect(pace.series('run', ['a', 'b', 'c'])).toEqual({
      a: [8, 7, 6, 0],
      b: [6, 0, 0, 14],
      c: [0, 0, 0, 0]
    })
  })

  test('a correction downwards does not draw negative tempo', () => {
    const pace = new PaceTracker()
    pace.record('run', 'a', 10, at(0))
    pace.record('run', 'a', 9, at(2.5))
    pace.record('run', 'a', 12, at(4.5))
    expect(pace.series('run', ['a']).a).toEqual([10, 0, 3])
  })

  test('what arrives after the last jump (e.g. the submits) does not stretch the curve', () => {
    const pace = new PaceTracker()
    pace.record('run', 'a', 7, at(0))
    pace.record('run', 'b', 6, at(0.5))
    pace.record('run', 'a', 14, at(2.5))
    pace.record('run', 'b', 6, at(9)) // same count again, much later
    pace.record('run', 'a', 14, at(20))
    expect(pace.series('run', ['a', 'b'])).toEqual({ a: [7, 7], b: [6, 0] })
  })

  test('stray taps before the run do not start the clock', () => {
    const pace = new PaceTracker()
    pace.record('run', 'a', 2, at(0))
    pace.record('run', 'a', 0, at(1)) // taken back: no run
    expect(pace.series('run', ['a']).a).toEqual([])
    pace.record('run', 'a', 3, at(5)) // a few taps, then nothing for a while
    pace.record('run', 'a', 4, at(60)) // the real run
    pace.record('run', 'a', 11, at(61.5))
    expect(pace.series('run', ['a']).a).toEqual([11])
  })

  describe('run started with its sound track', () => {
    test('time buckets count from the start beep, taps before it do not count for the tempo', () => {
      const pace = new PaceTracker()
      // start beep at 10 s, end beep at 40 s
      pace.start('run', at(10), at(40))
      pace.record('run', 'a', 2, at(8)) // too early
      expect(pace.series('run', ['a'])).toEqual({ a: [] })
      pace.record('run', 'a', 9, at(11.5))
      pace.record('run', 'b', 7, at(11.9))
      pace.record('run', 'a', 16, at(13))
      expect(pace.series('run', ['a', 'b'])).toEqual({ a: [9, 7], b: [7, 0] })
    })

    test('what is corrected after the end beep belongs to the last bucket of the run', () => {
      const pace = new PaceTracker()
      pace.start('run', at(0), at(30))
      pace.record('run', 'a', 80, at(29))
      pace.record('run', 'a', 82, at(31)) // the last two taps arrive late
      pace.record('run', 'a', 81, at(50)) // corrected before sending
      const { a } = pace.series('run', ['a'])
      expect(a).toHaveLength(15) // 30 s in buckets of 2 s, not longer
      expect(a[14]).toBe(81)
    })

    test('a run without a fixed time keeps counting', () => {
      const pace = new PaceTracker()
      pace.start('run', at(0), null)
      pace.record('run', 'a', 5, at(1))
      pace.record('run', 'a', 9, at(7))
      expect(pace.series('run', ['a']).a).toEqual([5, 0, 0, 4])
    })

    test('starting again (false start) begins a new curve; after a stop the first jump starts it as before', () => {
      const pace = new PaceTracker()
      pace.start('run', at(0), at(30))
      pace.record('run', 'a', 12, at(3))
      pace.start('run', at(60), at(90))
      expect(pace.series('run', ['a']).a).toEqual([])
      pace.record('run', 'a', 4, at(61))
      expect(pace.series('run', ['a']).a).toEqual([4])
      pace.stop('run')
      expect(pace.series('run', ['a']).a).toEqual([])
      pace.record('run', 'a', 3, at(200))
      expect(pace.series('run', ['a']).a).toEqual([3])
    })

    test('stop leaves a run alone that was not started with a track', () => {
      const pace = new PaceTracker()
      pace.record('run', 'a', 3, at(0))
      pace.stop('run')
      expect(pace.series('run', ['a']).a).toEqual([3])
    })
  })

  test('clear removes the runs of a tournament', () => {
    const pace = new PaceTracker()
    pace.record('t1|3', 'a', 5, at(0))
    pace.record('t2|3', 'a', 5, at(0))
    pace.clear('t1|')
    expect(pace.series('t1|3', ['a']).a).toEqual([])
    expect(pace.series('t2|3', ['a']).a).toEqual([5])
  })
})
