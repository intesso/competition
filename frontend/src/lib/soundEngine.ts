// The one sound this browser tab plays: the track of a slot, the music of a team or a jingle.
// (The jingle of a new record has a channel of its own, see celebration.ts.)
import { SoundItem } from '../contexts/ApiContextInterface'

export interface EngineState {
  item: SoundItem | null
  //   loading  asked to play, the sound has not started yet
  status: 'idle' | 'loading' | 'playing' | 'paused'
  durationSeconds: number | null
  // fading out, stops by itself
  fading: boolean
  volume: number
}

const VOLUME_KEY = 'soundVolume'

function storedVolume () {
  try {
    const value = parseFloat(window.localStorage.getItem(VOLUME_KEY) || '')
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1
  } catch {
    return 1
  }
}

let audio: HTMLAudioElement | null = null
let volume = storedVolume()
let state: EngineState = { item: null, status: 'idle', durationSeconds: null, fading: false, volume }
let fadeTimer = 0
const listeners = new Set<() => void>()

function update (change: Partial<EngineState>) {
  state = { ...state, ...change }
  listeners.forEach((listener) => listener())
}

function duration () {
  return audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null
}

function reset () {
  window.clearInterval(fadeTimer)
  if (audio) audio.volume = volume
  update({ item: null, status: 'idle', durationSeconds: null, fading: false })
}

function player () {
  if (audio) return audio
  const element = new Audio()
  element.preload = 'auto'
  element.addEventListener('playing', () => {
    if (state.item) update({ status: 'playing', durationSeconds: duration() })
  })
  element.addEventListener('pause', () => {
    // a pause of its own: the end, a stop and a new sound are handled where they happen
    if (state.item && state.status === 'playing' && !element.ended) update({ status: 'paused' })
  })
  element.addEventListener('durationchange', () => {
    if (state.item) update({ durationSeconds: duration() })
  })
  element.addEventListener('seeked', () => {
    if (state.item) update({})
  })
  element.addEventListener('ended', () => {
    if (state.item) reset()
  })
  audio = element
  return element
}

// changes with every change of what plays, not with the position (ask getPosition for that)
export function getEngineState () {
  return state
}

export function subscribeEngine (listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getPosition () {
  return audio && state.item ? audio.currentTime : 0
}

export function getVolume () {
  return volume
}

export function setVolume (value: number) {
  volume = Math.min(1, Math.max(0, value))
  try {
    window.localStorage.setItem(VOLUME_KEY, String(volume))
  } catch {
    // private mode: the volume is kept until the tab is closed
  }
  if (audio && !state.fading) audio.volume = volume
  update({ volume })
}

// Plays the sound from its beginning, in place of what was playing. Call it from a click handler, or on a page
// the user has clicked on before (browsers only allow sound after a user gesture).
export async function play (item: SoundItem, url: string) {
  const element = player()
  window.clearInterval(fadeTimer)
  element.pause()
  update({ item, status: 'loading', durationSeconds: null, fading: false })
  element.src = url
  element.volume = volume
  try {
    await element.play()
  } catch (error) {
    // replaced or stopped while it was loading: not a failure of this sound
    if (state.item !== item) return
    reset()
    throw error
  }
}

// For a track with a start beep: resolves with the position once the sound really runs (null: it was stopped).
export function waitUntilRunning (item: SoundItem): Promise<number | null> {
  const element = player()
  const before = element.currentTime
  return new Promise((resolve) => {
    const check = () => {
      if (state.item !== item || element.paused) resolve(null)
      else if (element.currentTime !== before) resolve(element.currentTime)
      else window.setTimeout(check, 10)
    }
    check()
  })
}

export function pause () {
  if (audio && state.item && !state.item.timed && state.status === 'playing' && !state.fading) audio.pause()
}

export async function resume () {
  if (audio && state.item && state.status === 'paused') await audio.play()
}

export function seek (seconds: number) {
  if (!audio || !state.item || state.item.timed || state.fading) return
  const end = duration()
  audio.currentTime = Math.max(0, end === null ? seconds : Math.min(seconds, end - 0.05))
}

// Stops the sound, at once or fading out over fadeMs.
export function stop (fadeMs = 0) {
  const element = audio
  if (!element || !state.item) return
  window.clearInterval(fadeTimer)
  if (fadeMs <= 0 || state.status !== 'playing') {
    const item = state.item
    reset()
    // reset first: the pause must not be taken for a pause of this sound
    if (item) element.pause()
    return
  }
  const item = state.item
  const start = performance.now()
  const from = element.volume
  update({ fading: true })
  fadeTimer = window.setInterval(() => {
    const left = 1 - (performance.now() - start) / fadeMs
    if (state.item !== item) {
      window.clearInterval(fadeTimer)
    } else if (left > 0) {
      element.volume = from * left
    } else {
      reset()
      element.pause()
    }
  }, 40)
}
