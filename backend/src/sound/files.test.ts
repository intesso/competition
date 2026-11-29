import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import { Readable } from 'stream'
import { contentType, getJingle, isAudioFile, listMusic, removeJingle, removeMusic, resolveSound, safeName, saveJingle, saveMusic, soundExists, statSound } from './files'

const TOURNAMENT = '11111111-1111-1111-1111-111111111111'
const PERFORMANCE = '22222222-2222-2222-2222-222222222222'

describe('sound files', () => {
  let root = ''
  const before = process.env.SOUNDS_DIR

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'competition-sounds-'))
    process.env.SOUNDS_DIR = root
    await fs.mkdir(path.join(root, '02_Einzelwettkampf'))
    await fs.writeFile(path.join(root, '02_Einzelwettkampf', '30sec Speed.mp3'), 'x')
    await fs.writeFile(path.join(root, 'notes.txt'), 'x')
  })

  afterAll(async () => {
    if (before === undefined) delete process.env.SOUNDS_DIR
    else process.env.SOUNDS_DIR = before
    await fs.rm(root, { recursive: true, force: true })
  })

  test('only files below the sounds folder can be reached', () => {
    expect(resolveSound('a/b.mp3', '/srv/sounds')).toBe(path.resolve('/srv/sounds/a/b.mp3'))
    expect(resolveSound('a/../b.mp3', '/srv/sounds')).toBe(path.resolve('/srv/sounds/b.mp3'))
    for (const outside of ['../secret.mp3', 'a/../../secret.mp3', '/etc/passwd', '', '.', 'a\0.mp3']) {
      expect(resolveSound(outside, '/srv/sounds')).toBeNull()
    }
    // a folder that only starts with the same name is outside too
    expect(resolveSound('../sounds-private/a.mp3', '/srv/sounds')).toBeNull()
  })

  test('only sound files are served', async () => {
    expect(isAudioFile('Track.MP3')).toBe(true)
    expect(isAudioFile('notes.txt')).toBe(false)
    expect(contentType('a.wav')).toBe('audio/wav')
    expect(await soundExists('02_Einzelwettkampf/30sec Speed.mp3')).toBe(true)
    expect(await soundExists('02_Einzelwettkampf/missing.mp3')).toBe(false)
    expect(await soundExists('02_Einzelwettkampf')).toBe(false)
    expect(await soundExists(null)).toBe(false)
    expect((await statSound('02_Einzelwettkampf/30sec Speed.mp3'))?.size).toBe(1)
    expect(await statSound('notes.txt')).toBeNull()
    expect(await statSound('../outside.mp3')).toBeNull()
  })

  test('the name of an uploaded music stays readable and safe', () => {
    expect(safeName('Team Züri – Show (final).MP3')).toBe('Team Zuri Show final.mp3')
    expect(safeName('../../etc/passwd.mp3')).toBe('....etcpasswd.mp3')
    expect(safeName('🎵.wav')).toBe('musik.wav')
  })

  test('music per performance: upload, replace, remove', async () => {
    expect(await listMusic(TOURNAMENT)).toEqual({})
    const first = await saveMusic(TOURNAMENT, PERFORMANCE, 'Show.mp3', Readable.from([Buffer.from('one')]))
    expect(first).toBe(path.join('music', TOURNAMENT, `${PERFORMANCE}__Show.mp3`))
    expect(await listMusic(TOURNAMENT)).toEqual({ [PERFORMANCE]: first })

    // a new file of the same performance replaces the old one
    const second = await saveMusic(TOURNAMENT, PERFORMANCE, 'Show neu.wav', Readable.from([Buffer.from('two')]))
    expect(await listMusic(TOURNAMENT)).toEqual({ [PERFORMANCE]: second })
    expect(await fs.readdir(path.join(root, 'music', TOURNAMENT))).toEqual([`${PERFORMANCE}__Show neu.wav`])

    expect(await removeMusic(TOURNAMENT, PERFORMANCE)).toBe(true)
    expect(await removeMusic(TOURNAMENT, PERFORMANCE)).toBe(false)
    expect(await listMusic(TOURNAMENT)).toEqual({})
  })

  test('what is not a sound file or has no content is refused, nothing is left behind', async () => {
    await expect(saveMusic(TOURNAMENT, PERFORMANCE, 'virus.exe', Readable.from([Buffer.from('x')]))).rejects.toThrow('not a sound file')
    await expect(saveMusic(TOURNAMENT, PERFORMANCE, 'leer.mp3', Readable.from([]))).rejects.toThrow('empty file')
    await expect(saveMusic('../x', PERFORMANCE, 'a.mp3', Readable.from([Buffer.from('x')]))).rejects.toThrow('unknown tournament or performance')
    expect(await fs.readdir(path.join(root, 'music', TOURNAMENT))).toEqual([])
    // a failed upload keeps the music that was there
    const kept = await saveMusic(TOURNAMENT, PERFORMANCE, 'Show.mp3', Readable.from([Buffer.from('one')]))
    await expect(saveMusic(TOURNAMENT, PERFORMANCE, 'leer.mp3', Readable.from([]))).rejects.toThrow('empty file')
    expect(await listMusic(TOURNAMENT)).toEqual({ [PERFORMANCE]: kept })
  })

  test('record jingle: none by default, upload, replace, back to the built-in one', async () => {
    expect(await getJingle()).toBeNull()
    const first = await saveJingle('Fanfare.mp3', Readable.from([Buffer.from('one')]))
    expect(first).toBe(path.join('jingle', 'record__Fanfare.mp3'))
    expect(await getJingle()).toBe(first)
    expect((await statSound(first))?.size).toBe(3)

    const second = await saveJingle('Tusch.wav', Readable.from([Buffer.from('two')]))
    expect(await getJingle()).toBe(second)
    expect(await fs.readdir(path.join(root, 'jingle'))).toEqual(['record__Tusch.wav'])

    // what is refused keeps the jingle that was there
    await expect(saveJingle('jingle.txt', Readable.from([Buffer.from('x')]))).rejects.toThrow('not a sound file')
    await expect(saveJingle('leer.mp3', Readable.from([]))).rejects.toThrow('empty file')
    expect(await getJingle()).toBe(second)

    expect(await removeJingle()).toBe(true)
    expect(await removeJingle()).toBe(false)
    expect(await getJingle()).toBeNull()
  })

  test('a record jingle put into the folder by hand is used, other files there are left alone', async () => {
    await fs.mkdir(path.join(root, 'jingle'), { recursive: true })
    await fs.writeFile(path.join(root, 'jingle', 'Record.mp3'), 'x')
    await fs.writeFile(path.join(root, 'jingle', 'podium.mp3'), 'x')
    await fs.writeFile(path.join(root, 'jingle', 'record.txt'), 'x')
    expect(await getJingle()).toBe(path.join('jingle', 'Record.mp3'))
    expect(await removeJingle()).toBe(true)
    expect((await fs.readdir(path.join(root, 'jingle'))).sort()).toEqual(['podium.mp3', 'record.txt'])
  })
})
