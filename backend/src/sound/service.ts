import { IGetApplicationContext } from '../../applicationContext'
import { listMusic as listMusicFiles, soundExists } from './files'
import { ISoundContext, PerformanceMusic, SlotSound, SlotTrack } from './interfaces'

export class SoundService implements ISoundContext {
  getApplicationContext
  constructor (getApplicationContext: IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  // What the queue dashboard can play for the current slot: the track of the category if it has one
  // (counted disciplines, compulsory: one sound for all fields), else the music of each performance.
  async getSlotSound (tournamentId: string): Promise<SlotSound | null> {
    const slot = await this.getApplicationContext().live.getSlotView(tournamentId)
    if (!slot) return null
    const withTrack = slot.performances.find(p => p.soundFile)
    let track: SlotTrack | null = null
    if (withTrack && withTrack.soundFile) {
      track = {
        file: withTrack.soundFile,
        exists: await soundExists(withTrack.soundFile),
        categoryName: withTrack.categoryName,
        startSeconds: withTrack.soundStartSeconds,
        durationSeconds: withTrack.durationSeconds,
        sectionSeconds: withTrack.sectionSeconds
      }
    }
    const files = await listMusicFiles(tournamentId)
    const music: PerformanceMusic[] = slot.performances
      .filter(p => !p.soundFile)
      .map(p => ({
        performanceId: p.performanceId,
        slotNumber: slot.slotNumber,
        locationName: p.locationName,
        performerName: p.performerName,
        performerNumber: p.performerNumber,
        clubName: p.clubName,
        categoryName: p.categoryName,
        file: files[p.performanceId] ?? null
      }))
    return { tournamentId, slotNumber: slot.slotNumber, track, music }
  }

  // every performance of the tournament that brings its own music (its category has no track), with the uploaded file
  async listMusic (tournamentId: string): Promise<PerformanceMusic[]> {
    const ctx = this.getApplicationContext()
    const plan = (await ctx.tournament.getTournamentPlan(tournamentId)) || []
    const files = await listMusicFiles(tournamentId)
    const hasTrack = new Map<string, boolean>()
    const result: PerformanceMusic[] = []
    for (const p of plan) {
      if (!p.performanceId) continue
      if (!hasTrack.has(p.categoryId)) {
        const category = (await ctx.judging.getCategory(p.categoryId)) as { soundFile?: string | null } | null
        hasTrack.set(p.categoryId, !!category?.soundFile)
      }
      if (hasTrack.get(p.categoryId)) continue
      result.push({
        performanceId: p.performanceId,
        slotNumber: typeof p.slotNumber === 'string' ? parseInt(p.slotNumber) : p.slotNumber,
        locationName: p.locationName,
        performerName: p.performerName,
        performerNumber: p.performerNumber === undefined || p.performerNumber === null ? null : Number(p.performerNumber),
        clubName: p.clubName,
        categoryName: p.categoryName,
        file: files[p.performanceId] ?? null
      })
    }
    return result
  }
}
