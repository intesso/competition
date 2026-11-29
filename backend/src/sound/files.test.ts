import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import { Readable } from 'stream'
import { contentType, getJingle, isAudioFile, listLibrary, listMusic, removeJingle, removeJingleFile, removeMusic, resolveSound, safeName, saveJingle, saveJingleFile, saveMusic, soundExists, statSound } from './files'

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
    // a jingle that only starts with the word is a jingle like any other
    await fs.writeFile(path.join(root, 'jingle', 'Recordbreaker.mp3'), 'x')
    expect(await getJingle()).toBe(path.join('jingle', 'Record.mp3'))
    expect(await removeJingle()).toBe(true)
    expect((await fs.readdir(path.join(root, 'jingle'))).sort()).toEqual(['Recordbreaker.mp3', 'podium.mp3', 'record.txt'])
    await fs.rm(path.join(root, 'jingle'), { recursive: true })
  })

  test('jingle board: the jingles of the event and the other folders, without the music of the teams and the record jingle', async () => {
    await fs.mkdir(path.join(root, '02_Einzelwettkampf', 'Z_Archiv'), { recursive: true })
    await fs.writeFile(path.join(root, '02_Einzelwettkampf', 'Z_Archiv', 'alt.wav'), 'x')
    await fs.mkdir(path.join(root, '05_Rangverkündung'))
    await fs.writeFile(path.join(root, '05_Rangverkündung', 'Nationalhymne.mp3'), 'x')
    await fs.mkdir(path.join(root, 'leer'))
    await fs.writeFile(path.join(root, 'Gong.mp3'), 'x')
    await fs.writeFile(path.join(root, '.DS_Store'), 'x')
    await saveMusic(TOURNAMENT, PERFORMANCE, 'Show.mp3', Readable.from([Buffer.from('one')]))
    await saveJingle('Fanfare.mp3', Readable.from([Buffer.from('one')]))
    const tusch = await saveJingleFile('Tusch 2.mp3', Readable.from([Buffer.from('one')]))
    const einmarsch = await saveJingleFile('Einmarsch.wav', Readable.from([Buffer.from('one')]))
    expect(tusch).toBe(path.join('jingle', 'Tusch 2.mp3'))

    expect(await listLibrary()).toEqual({
      jingles: [{ file: einmarsch, name: 'Einmarsch' }, { file: tusch, name: 'Tusch 2' }],
      folders: [
        { name: '', files: [{ file: 'Gong.mp3', name: 'Gong' }] },
        {
          name: '02_Einzelwettkampf',
          files: [
            { file: path.join('02_Einzelwettkampf', '30sec Speed.mp3'), name: '30sec Speed' },
            { file: path.join('02_Einzelwettkampf', 'Z_Archiv', 'alt.wav'), name: 'Z_Archiv / alt' }
          ]
        },
        { name: '05_Rangverkündung', files: [{ file: path.join('05_Rangverkündung', 'Nationalhymne.mp3'), name: 'Nationalhymne' }] }
      ]
    })
  })

  test('jingles: a name that stands for the record jingle is changed, only jingles can be removed', async () => {
    const jingle = await saveJingleFile('record.mp3', Readable.from([Buffer.from('one')]))
    expect(jingle).toBe(path.join('jingle', 'jingle record.mp3'))
    expect(await getJingle()).toBe(path.join('jingle', 'record__Fanfare.mp3'))
    await expect(saveJingleFile('notes.txt', Readable.from([Buffer.from('x')]))).rejects.toThrow('not a sound file')

    expect(await removeJingleFile(path.join('jingle', 'record__Fanfare.mp3'))).toBe(false)
    expect(await removeJingleFile(path.join('02_Einzelwettkampf', '30sec Speed.mp3'))).toBe(false)
    expect(await removeJingleFile(path.join('jingle', '..', 'Gong.mp3'))).toBe(false)
    expect(await removeJingleFile('../outside.mp3')).toBe(false)
    expect(await removeJingleFile(jingle)).toBe(true)
    expect(await removeJingleFile(jingle)).toBe(false)
    expect(await soundExists('Gong.mp3')).toBe(true)
    expect(await getJingle()).toBe(path.join('jingle', 'record__Fanfare.mp3'))
  })
})
