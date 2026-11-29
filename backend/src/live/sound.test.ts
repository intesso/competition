import { COMMAND_TTL_MS, sanitizeItem, SoundState } from './sound'

const T = 'tournament'
const music = { key: 'performance-1', kind: 'music', title: 'Show.mp3', file: 'music/t/performance-1__Show.mp3', timed: false }
const track = { key: 'track|a/30s.mp3', kind: 'track', title: '30s.mp3', file: 'a/30s.mp3', timed: true }

describe('sound of a tournament: who plays and what is playing', () => {
  test('a sound desk counts while it is connected, a reconnect does not drop it', () => {
    const sound = new SoundState()
    expect(sound.view(T, 0)).toEqual({ desks: 0, playback: null, command: null })
    const first = sound.connect(T, 'desk', true)
    const dashboard = sound.connect(T, 'dashboard', false)
    expect(sound.desks(T)).toBe(1)
    // the browser opens the new connection before the old one is closed
    const second = sound.connect(T, 'desk', true)
    first()
    first()
    expect(sound.desks(T)).toBe(1)
    second()
    dashboard()
    expect(sound.desks(T)).toBe(0)
    expect(sound.desks('other')).toBe(0)
  })

  test('what a device plays is shown to the others until it stops', () => {
    const sound = new SoundState()
    expect(sound.report(T, 'desk', { item: music, status: 'playing', positionSeconds: 1.5, durationSeconds: 120 }, 1000)).toBe(true)
    expect(sound.view(T, 2000).playback).toEqual({ device: 'desk', item: music, status: 'playing', positionSeconds: 1.5, reportedAt: 1000, durationSeconds: 120 })
    expect(sound.report(T, 'desk', { item: music, status: 'paused', positionSeconds: 40, durationSeconds: 120 }, 5000)).toBe(true)
    expect(sound.view(T, 999000).playback?.status).toBe('paused')
    // only the device that plays can report the end
    expect(sound.report(T, 'dashboard', null, 6000)).toBe(false)
    expect(sound.view(T, 6000).playback).not.toBeNull()
    expect(sound.report(T, 'desk', null, 7000)).toBe(true)
    expect(sound.view(T, 7000).playback).toBeNull()
  })

  test('a sound that is over is forgotten even if the device never said so', () => {
    const sound = new SoundState()
    sound.report(T, 'desk', { item: track, status: 'playing', positionSeconds: 10, durationSeconds: 40 }, 0)
    expect(sound.view(T, 30000).playback).not.toBeNull()
    expect(sound.view(T, 34000).playback).toBeNull()
    // without a known length it stays until the device stops or disconnects
    sound.report(T, 'desk', { item: track, status: 'playing', positionSeconds: 0, durationSeconds: null }, 0)
    expect(sound.view(T, 3600000).playback).not.toBeNull()
  })

  test('the playback of a device ends with its connection', () => {
    const sound = new SoundState()
    const disconnect = sound.connect(T, 'dashboard', false)
    sound.report(T, 'dashboard', { item: music, status: 'playing', positionSeconds: 0, durationSeconds: 100 }, 0)
    disconnect()
    expect(sound.view(T, 1000).playback).toBeNull()

    // a desk that reconnects keeps playing
    const first = sound.connect(T, 'desk', true)
    sound.report(T, 'desk', { item: music, status: 'playing', positionSeconds: 0, durationSeconds: 100 }, 0)
    const second = sound.connect(T, 'desk', true)
    first()
    expect(sound.view(T, 1000).playback).not.toBeNull()
    second()
    expect(sound.view(T, 1000).playback).toBeNull()
  })

  test('what is not a playback is refused', () => {
    const sound = new SoundState()
    expect(sound.report(T, 'desk', { item: music, status: 'loud', positionSeconds: 0 }, 0)).toBe(false)
    expect(sound.report(T, 'desk', { item: music, status: 'playing', positionSeconds: -1 }, 0)).toBe(false)
    expect(sound.report(T, 'desk', { item: { ...music, kind: 'video' }, status: 'playing', positionSeconds: 0 }, 0)).toBe(false)
    expect(sound.report(T, '', { item: music, status: 'playing', positionSeconds: 0 }, 0)).toBe(false)
    expect(sound.view(T, 0).playback).toBeNull()
    expect(sanitizeItem({ ...music, extra: 'x', timed: 'yes' })).toEqual({ ...music, timed: false })
    expect(sanitizeItem({ ...music, file: '' })).toBeNull()
    expect(sanitizeItem(null)).toBeNull()
  })

  test('commands reach the desks that are connected now, not one that connects later', () => {
    const sound = new SoundState()
    const play = sound.command(T, { action: 'play', item: track, extra: 'x' }, 1000)
    expect(play).toEqual({ id: expect.any(String), at: 1000, action: 'play', item: track })
    expect(sound.view(T, 1000 + COMMAND_TTL_MS).command).toEqual(play)
    expect(sound.view(T, 1001 + COMMAND_TTL_MS).command).toBeNull()

    const stop = sound.command(T, { action: 'stop', fadeMs: 60000 }, 2000)
    expect(stop).toEqual({ id: expect.any(String), at: 2000, action: 'stop', fadeMs: 10000 })
    expect(stop?.id).not.toBe(play?.id)
    expect(sound.command(T, { action: 'seek', positionSeconds: 12.5 }, 2000)?.positionSeconds).toBe(12.5)
    expect(sound.command(T, { action: 'record' }, 2000)?.action).toBe('record')
  })

  test('what is not a command is refused and leaves the last command', () => {
    const sound = new SoundState()
    const stop = sound.command(T, { action: 'stop' }, 1000)
    expect(sound.command(T, { action: 'explode' }, 1000)).toBeNull()
    expect(sound.command(T, { action: 'play' }, 1000)).toBeNull()
    expect(sound.command(T, { action: 'play', item: { ...track, file: 7 } }, 1000)).toBeNull()
    expect(sound.command(T, { action: 'seek', positionSeconds: 'x' }, 1000)).toBeNull()
    expect(sound.command(T, null, 1000)).toBeNull()
    expect(sound.view(T, 1000).command).toEqual(stop)
  })

  test('clearing a tournament forgets playback and command, the desks stay connected', () => {
    const sound = new SoundState()
    sound.connect(T, 'desk', true)
    sound.report(T, 'desk', { item: music, status: 'playing', positionSeconds: 0, durationSeconds: 100 }, 0)
    sound.command(T, { action: 'stop' }, 0)
    sound.clear(T)
    expect(sound.view(T, 0)).toEqual({ desks: 1, playback: null, command: null })
  })
})
