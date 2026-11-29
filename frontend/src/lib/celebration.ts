// Confetti cannons (canvas) and the record jingle: a fanfare built in here (Web Audio, synthesised) that an event
// can replace by a sound file of its own.

import { getVolume } from './soundEngine'

const COLORS = ['#e30613', '#ffffff', '#ffd166', '#4cc2ff', '#3ddc97', '#ff7ab6', '#c08bff']

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  rot: number
  vr: number
  w: number
  h: number
  color: string
  shape: 'rect' | 'circle' | 'ribbon'
  life: number
}

// Fires confetti from the two lower corners into the canvas. Returns a stop function.
export function fireConfetti (canvas: HTMLCanvasElement, bursts = 3): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => undefined
  const dpr = window.devicePixelRatio || 1
  const resize = () => {
    canvas.width = canvas.clientWidth * dpr
    canvas.height = canvas.clientHeight * dpr
  }
  resize()
  window.addEventListener('resize', resize)

  const particles: Particle[] = []
  const shoot = (fromLeft: boolean, count: number) => {
    const W = canvas.width; const H = canvas.height
    for (let i = 0; i < count; i++) {
      const angle = (fromLeft ? -60 : -120) + (Math.random() - 0.5) * 40 // degrees, upwards and inwards
      const speed = (0.9 + Math.random() * 0.8) * Math.sqrt(H) * 1.15
      const rad = angle * Math.PI / 180
      particles.push({
        x: fromLeft ? W * 0.02 : W * 0.98,
        y: H * 1.01,
        vx: Math.cos(rad) * speed,
        vy: Math.sin(rad) * speed,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.4,
        w: (6 + Math.random() * 8) * dpr,
        h: (8 + Math.random() * 14) * dpr,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        shape: Math.random() < 0.15 ? 'circle' : Math.random() < 0.3 ? 'ribbon' : 'rect',
        life: 0
      })
    }
  }

  const timers: number[] = []
  for (let b = 0; b < bursts; b++) {
    timers.push(window.setTimeout(() => { shoot(true, 160); shoot(false, 160) }, b * 900))
  }

  let raf = 0
  let last = performance.now()
  const gravity = 0.32 * dpr
  const tick = (now: number) => {
    const dt = Math.min(2, (now - last) / 16.7)
    last = now
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const p of particles) {
      p.life += dt
      p.vx *= Math.pow(0.985, dt)
      p.vy = p.vy * Math.pow(0.985, dt) + gravity * dt
      // flutter once falling
      if (p.vy > 0) p.vx += Math.sin((p.life + p.rot * 10) / 8) * 0.25 * dpr
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.rot += p.vr * dt
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.fillStyle = p.color
      if (p.shape === 'circle') {
        ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill()
      } else if (p.shape === 'ribbon') {
        ctx.scale(1, Math.cos(p.life / 4))
        ctx.fillRect(-p.w / 4, -p.h, p.w / 2, p.h * 2)
      } else {
        ctx.scale(1, Math.cos(p.life / 5))
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      }
      ctx.restore()
    }
    // drop particles below the screen
    for (let i = particles.length - 1; i >= 0; i--) if (particles[i].y > canvas.height + 60 && particles[i].vy > 0) particles.splice(i, 1)
    if (particles.length || timers.some(t => t)) raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  timers.push(window.setTimeout(() => { timers.length = 0 }, bursts * 900 + 50))

  return () => {
    cancelAnimationFrame(raf)
    timers.forEach(t => clearTimeout(t))
    window.removeEventListener('resize', resize)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }
}

// ---------------- sound ----------------

let audioCtx: AudioContext | null = null

// Browsers only allow sound after a user gesture: call this from a click handler once.
export async function unlockAudio (): Promise<boolean> {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    audioCtx = audioCtx || new Ctx()
    if (audioCtx.state === 'suspended') await audioCtx.resume()
    return audioCtx.state === 'running'
  } catch {
    return false
  }
}

export function audioReady () {
  return audioCtx?.state === 'running'
}

function brass (ctx: AudioContext, out: AudioNode, freq: number, start: number, dur: number, gain = 0.18) {
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(gain, start + 0.03)
  g.gain.setValueAtTime(gain, start + Math.max(0.04, dur - 0.08))
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(freq * 2, start)
  filter.frequency.exponentialRampToValueAtTime(freq * 6, start + 0.06)
  filter.frequency.exponentialRampToValueAtTime(freq * 3, start + dur)
  filter.connect(g)
  g.connect(out)
  for (const detune of [-6, 0, 6]) {
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(freq, start)
    o.detune.setValueAtTime(detune, start)
    o.connect(filter)
    o.start(start)
    o.stop(start + dur + 0.05)
  }
}

function pop (ctx: AudioContext, out: AudioNode, start: number) {
  const len = Math.floor(ctx.sampleRate * 0.25)
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3)
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 900
  bp.Q.value = 0.7
  const g = ctx.createGain()
  g.gain.value = 0.9
  src.connect(bp); bp.connect(g); g.connect(out)
  src.start(start)
}

const FANFARE_MS = 3600
// the built-in fanfare that is playing (its volume, to stop it)
let fanfare: GainNode | null = null

// Two confetti "pops" and a short fanfare (about 3 s).
export function playRecordJingle () {
  if (!audioCtx || audioCtx.state !== 'running') return false
  const ctx = audioCtx
  const master = ctx.createGain()
  master.gain.value = 0.8 * getVolume()
  fanfare = master
  // simple echo for some room
  const delay = ctx.createDelay()
  delay.delayTime.value = 0.18
  const feedback = ctx.createGain()
  feedback.gain.value = 0.25
  delay.connect(feedback); feedback.connect(delay); delay.connect(master)
  master.connect(ctx.destination)
  const bus = ctx.createGain()
  bus.connect(master); bus.connect(delay)

  const t = ctx.currentTime + 0.05
  pop(ctx, master, t)
  pop(ctx, master, t + 0.12)
  // fanfare: G4 C5 E5 G5 – G5 E5 – C6 (held chord)
  const n = { G4: 392, C5: 523.25, E5: 659.25, G5: 783.99, C6: 1046.5, E4: 329.63 }
  const seq: [number, number, number][] = [
    [n.G4, 0.35, 0.14], [n.C5, 0.5, 0.14], [n.E5, 0.65, 0.14], [n.G5, 0.8, 0.3],
    [n.E5, 1.15, 0.14], [n.G5, 1.3, 0.5]
  ]
  for (const [f, at, d] of seq) brass(ctx, bus, f, t + at, d)
  for (const f of [n.C5, n.E5, n.G5, n.C6]) brass(ctx, bus, f, t + 1.9, 1.3, 0.12)
  brass(ctx, bus, n.C5 / 2, t + 1.9, 1.3, 0.1)
  return true
}

// ---------------- the jingle of a new record ----------------

// the sound file that is playing, the one that fades out, and the timers around them
let jingleFile: HTMLAudioElement | null = null
let fading: HTMLAudioElement | null = null
let fadeTimer = 0
let endTimer = 0

// Plays the jingle of a new record: the sound file of the event (url), or the built-in fanfare if there is none or
// it cannot be played. Call it from a click handler (browsers only allow sound after a user gesture).
// Returns what plays (null: no sound on this device); onEnd is called when it has played to its end.
export async function playJingle (url: string | null, onEnd?: () => void): Promise<'file' | 'fanfare' | null> {
  stopJingle()
  // started inside the click, for the fanfare and as the way back if the file fails
  const unlocked = unlockAudio()
  if (url) {
    const player = new Audio(url)
    player.volume = getVolume()
    jingleFile = player
    player.onended = () => {
      if (jingleFile === player) jingleFile = null
      onEnd?.()
    }
    try {
      await player.play()
      return 'file'
    } catch {
      // stopped while it was loading: stay silent
      if (jingleFile !== player) return null
      jingleFile = null
    }
  }
  if (!(await unlocked) || !playRecordJingle()) return null
  endTimer = window.setTimeout(() => onEnd?.(), FANFARE_MS)
  return 'fanfare'
}

// Stops the jingle, at once or fading out over fadeMs.
export function stopJingle (fadeMs = 0) {
  window.clearTimeout(endTimer)
  window.clearInterval(fadeTimer)
  fading?.pause()
  fading = null
  if (fanfare && audioCtx) {
    fanfare.gain.cancelScheduledValues(audioCtx.currentTime)
    fanfare.gain.setTargetAtTime(0, audioCtx.currentTime, Math.max(0.02, fadeMs / 4000))
  }
  fanfare = null
  const player = jingleFile
  jingleFile = null
  if (!player) return
  if (fadeMs <= 0 || player.paused) {
    player.pause()
    return
  }
  fading = player
  const volume = player.volume
  const start = performance.now()
  fadeTimer = window.setInterval(() => {
    const left = 1 - (performance.now() - start) / fadeMs
    if (left > 0) {
      player.volume = volume * left
      return
    }
    window.clearInterval(fadeTimer)
    player.pause()
    if (fading === player) fading = null
  }, 40)
}
