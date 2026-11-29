// Speed of the skippers over time ("tempo"): jumps per time bucket since the run of a slot started.
// Kept in memory only. Source is the middle count of the judges of a performance, so one judge who is
// behind for a moment does not bend the curve.

export const PACE_BUCKET_MS = 2000
// 5 minutes; everything later goes into the last bucket
export const PACE_MAX_BUCKETS = 150
// a few stray taps long before the run do not start the clock for good
const IDLE_RESTART_MS = 15000
const STRAY_COUNT = 5

interface Run {
  startedAt: number
  lastAt: number
  // performanceId -> count at the end of each bucket (sparse)
  counts: Map<string, number[]>
}

export function median (values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export class PaceTracker {
  private runs = new Map<string, Run>()

  // count: current middle count of the judges for this performance
  record (runKey: string, performanceId: string, count: number, now: number) {
    let run = this.runs.get(runKey)
    if (run && now - run.lastAt > IDLE_RESTART_MS && this.highest(run) <= STRAY_COUNT) {
      // only stray taps so far and then nothing for a while: the real run starts now
      this.runs.delete(runKey)
      run = undefined
    }
    if (!run) {
      // the run starts with the first count
      if (!(count > 0)) return
      run = { startedAt: now, lastAt: now, counts: new Map() }
      this.runs.set(runKey, run)
    }
    run.lastAt = now
    const bucket = Math.min(PACE_MAX_BUCKETS - 1, Math.max(0, Math.floor((now - run.startedAt) / PACE_BUCKET_MS)))
    const counts = run.counts.get(performanceId) ?? []
    counts[bucket] = Math.max(0, count)
    run.counts.set(performanceId, counts)
    // everything taken back again (e.g. a tap by mistake): no run yet
    if (this.highest(run, true) <= 0) this.runs.delete(runKey)
  }

  // jumps per bucket for each performance, all with the same length (aligned in time).
  // The series ends with the last bucket in which anybody of the run jumped: what comes in later without
  // new jumps (e.g. the submits after the run) does not stretch it.
  series (runKey: string, performanceIds: string[]): { [performanceId: string]: number[] } {
    const run = this.runs.get(runKey)
    const jumpsOf = (counts: number[], length: number) => {
      const jumps: number[] = []
      let previous = 0
      for (let i = 0; i < length; i++) {
        // no input in a bucket: the count did not change
        const current = counts[i] ?? previous
        jumps.push(Math.max(0, current - previous))
        previous = current
      }
      return jumps
    }
    let length = 0
    if (run) {
      for (const counts of run.counts.values()) {
        const jumps = jumpsOf(counts, counts.length)
        for (let i = jumps.length - 1; i >= length; i--) {
          if (jumps[i] > 0) {
            length = i + 1
            break
          }
        }
      }
    }
    const result: { [performanceId: string]: number[] } = {}
    for (const id of performanceIds) {
      result[id] = jumpsOf(run?.counts.get(id) ?? [], length)
    }
    return result
  }

  clear (prefix: string) {
    for (const key of [...this.runs.keys()]) {
      if (key.startsWith(prefix)) this.runs.delete(key)
    }
  }

  private highest (run: Run, latestOnly = false) {
    let highest = 0
    for (const counts of run.counts.values()) {
      const values = counts.filter(v => v !== undefined)
      if (values.length === 0) continue
      highest = Math.max(highest, latestOnly ? values[values.length - 1] : Math.max(...values))
    }
    return highest
  }
}
