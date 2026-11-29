// the track of a counted discipline or of the compulsory: one sound for all performances of the slot
export interface SlotTrack {
  file: string
  exists: boolean
  categoryName: string
  // position of the start beep in the file; null: the track is just played (no timed run)
  startSeconds: number | null
  durationSeconds: number | null
  sectionSeconds: number | null
}

// the music a team handed in for one performance
export interface PerformanceMusic {
  performanceId: string
  slotNumber: number | null
  locationName: string
  performerName: string
  performerNumber: number | null
  clubName: string
  categoryName: string
  // relative path below the sounds folder, null: nothing uploaded
  file: string | null
}

// what can be played for the current slot of the queue
export interface SlotSound {
  tournamentId: string
  slotNumber: number | null
  track: SlotTrack | null
  music: PerformanceMusic[]
}

export interface ISoundContext {
  getSlotSound: (tournamentId: string) => Promise<SlotSound | null>
  listMusic: (tournamentId: string) => Promise<PerformanceMusic[]>
}
