// Who plays the sound of a tournament, and what is playing. Memory only.
//
// Sound is played by a browser: the tournament queue dashboard itself, or a sound desk (/admin/sound) opened on
// another notebook, the one connected to the sound system. Every device that plays tells what it plays
// (playback), so the others can show it. A device that does not play itself sends commands; the sound desks
// carry them out.

export type LiveSoundKind = 'track' | 'music' | 'jingle'

// what a deck plays: a sound file below the sounds folder
export interface LiveSoundItem {
  // 'track|<file>' for the track of a slot, the performanceId for a music, the file for a jingle
  key: string
  kind: LiveSoundKind
  title: string
  file: string
  // track with a start beep: the run of the slot starts with it (no pause, no seeking)
  timed: boolean
}

export interface LivePlayback {
  // the device that plays
  device: string
  item: LiveSoundItem
  status: 'playing' | 'paused'
  // where the sound was when the device reported it (server time, ms)
  positionSeconds: number
  reportedAt: number
  durationSeconds: number | null
}

export type LiveSoundAction = 'play' | 'pause' | 'resume' | 'stop' | 'seek' | 'record' | 'recordStop'

// a command for the sound desks, from a device that does not play itself
export interface LiveSoundCommand {
  id: string
  // server time (ms)
  at: number
  action: LiveSoundAction
  item?: LiveSoundItem
  positionSeconds?: number
  fadeMs?: number
}

export interface LiveSoundView {
  // sound desks connected right now
  desks: number
  playback: LivePlayback | null
  command: LiveSoundCommand | null
}

// a command is for the desks that are connected now, not for one that connects later
export const COMMAND_TTL_MS = 5000
// a device that does not report the end of a sound (closed, crashed) is forgotten shortly after the sound is over
const PLAYBACK_GRACE_MS = 3000

const ACTIONS: LiveSoundAction[] = ['play', 'pause', 'resume', 'stop', 'seek', 'record', 'recordStop']
const KINDS: LiveSoundKind[] = ['track', 'music', 'jingle']

const text = (value: unknown, max: number) => (typeof value === 'string' && value.length > 0 && value.length <= max ? value : null)
const seconds = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

export function sanitizeItem (input: unknown): LiveSoundItem | null {
  const item = (input || {}) as Partial<LiveSoundItem>
  const key = text(item.key, 600)
  const title = text(item.title, 300)
  const file = text(item.file, 500)
  if (!key || !title || !file || !KINDS.includes(item.kind as LiveSoundKind)) return null
  return { key, kind: item.kind as LiveSoundKind, title, file, timed: item.timed === true }
}

interface TournamentSound {
  // device -> number of connections (a browser reconnects before the old connection is gone)
  desks: Map<string, number>
  playback: LivePlayback | null
  command: LiveSoundCommand | null
}

export class SoundState {
  private tournaments = new Map<string, TournamentSound>()
  private counter = 0

  private get (tournamentId: string) {
    let sound = this.tournaments.get(tournamentId)
    if (!sound) {
      sound = { desks: new Map(), playback: null, command: null }
      this.tournaments.set(tournamentId, sound)
    }
    return sound
  }

  // a device listens to the tournament; desk: it plays the commands of the others.
  // Returns what to call when the connection is gone.
  connect (tournamentId: string, device: string, desk: boolean) {
    const sound = this.get(tournamentId)
    if (desk) sound.desks.set(device, (sound.desks.get(device) ?? 0) + 1)
    let open = true
    return () => {
      if (!open) return
      open = false
      if (desk) {
        const connections = (sound.desks.get(device) ?? 1) - 1
        if (connections > 0) sound.desks.set(device, connections)
        else sound.desks.delete(device)
      }
      // what the device was playing cannot be followed any more (a desk that only reconnects reports again)
      if (sound.playback?.device === device && !sound.desks.has(device)) sound.playback = null
    }
  }

  // a device tells what it plays; playback null: nothing any more
  report (tournamentId: string, device: string, input: unknown, now: number): boolean {
    if (!text(device, 100)) return false
    const sound = this.get(tournamentId)
    if (input === null || input === undefined) {
      // only the device that plays can say that it stopped
      if (sound.playback?.device !== device) return false
      sound.playback = null
      return true
    }
    const playback = input as Partial<LivePlayback>
    const item = sanitizeItem(playback.item)
    const positionSeconds = seconds(playback.positionSeconds)
    if (!item || positionSeconds === null || (playback.status !== 'playing' && playback.status !== 'paused')) return false
    sound.playback = { device, item, status: playback.status, positionSeconds, reportedAt: now, durationSeconds: seconds(playback.durationSeconds) }
    return true
  }

  // a command for the sound desks; null: not a valid command
  command (tournamentId: string, input: unknown, now: number): LiveSoundCommand | null {
    const raw = (input || {}) as Partial<LiveSoundCommand>
    if (!ACTIONS.includes(raw.action as LiveSoundAction)) return null
    const command: LiveSoundCommand = { id: `${now}-${++this.counter}`, at: now, action: raw.action as LiveSoundAction }
    if (command.action === 'play') {
      const item = sanitizeItem(raw.item)
      if (!item) return null
      command.item = item
    }
    if (command.action === 'seek') {
      const positionSeconds = seconds(raw.positionSeconds)
      if (positionSeconds === null) return null
      command.positionSeconds = positionSeconds
    }
    const fadeMs = seconds(raw.fadeMs)
    if (fadeMs !== null) command.fadeMs = Math.min(fadeMs, 10000)
    this.get(tournamentId).command = command
    return command
  }

  desks (tournamentId: string) {
    return this.tournaments.get(tournamentId)?.desks.size ?? 0
  }

  view (tournamentId: string, now: number): LiveSoundView {
    const sound = this.tournaments.get(tournamentId)
    if (!sound) return { desks: 0, playback: null, command: null }
    const playback = sound.playback
    if (playback && playback.status === 'playing' && playback.durationSeconds !== null) {
      const position = playback.positionSeconds + (now - playback.reportedAt) / 1000
      if (position > playback.durationSeconds + PLAYBACK_GRACE_MS / 1000) sound.playback = null
    }
    if (sound.command && now - sound.command.at > COMMAND_TTL_MS) sound.command = null
    return { desks: sound.desks.size, playback: sound.playback, command: sound.command }
  }

  clear (tournamentId: string) {
    const sound = this.tournaments.get(tournamentId)
    if (!sound) return
    sound.playback = null
    sound.command = null
  }
}
