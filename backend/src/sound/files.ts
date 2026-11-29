// Sound files on the competition computer: the tracks of the counted disciplines and of the compulsory
// (referenced by Category.soundFile) and the music the athletes/teams hand in for freestyle and show.
//
// Everything lives below one folder, SOUNDS_DIR in backend/.env (default ./sounds):
//   <SOUNDS_DIR>/<Category.soundFile>                              e.g. 02_Einzelwettkampf/30sec (SRSS) Single Rope Speed Sprint.mp3
//   <SOUNDS_DIR>/music/<tournamentId>/<performanceId>__<name>.mp3   uploaded per performance
//   <SOUNDS_DIR>/jingle/<name>.mp3                                 jingles of the event (uploaded or put there)
//   <SOUNDS_DIR>/jingle/record__<name>.mp3                         the jingle of a new record (optional, see getJingle)
import { createReadStream, createWriteStream, promises as fs } from 'fs'
import { extname, join, resolve, sep } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'

export const MUSIC_FOLDER = 'music'
export const JINGLE_FOLDER = 'jingle'
// the jingle played for a new record is the sound file in the jingle folder called "record.<ext>" or
// "record__<name>.<ext>"
export const RECORD_JINGLE = 'record'
const RECORD_JINGLE_NAME = /^record(__.*)?\.[^.]+$/i
export const MAX_UPLOAD_BYTES = 80 * 1024 * 1024

const CONTENT_TYPES: { [extension: string]: string } = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac'
}

export function soundsDir () {
  return resolve(process.env.SOUNDS_DIR || './sounds')
}

export function isAudioFile (name: string) {
  return extname(name).toLowerCase() in CONTENT_TYPES
}

export function contentType (name: string) {
  return CONTENT_TYPES[extname(name).toLowerCase()] || 'application/octet-stream'
}

// Absolute path of a file below the sounds folder, or null if the path would leave it.
export function resolveSound (relativePath: string, root = soundsDir()): string | null {
  if (typeof relativePath !== 'string' || !relativePath || relativePath.includes('\0')) return null
  const file = resolve(root, relativePath)
  return file === root || !file.startsWith(root + sep) ? null : file
}

export async function soundExists (relativePath: string | null | undefined) {
  const file = relativePath ? resolveSound(relativePath) : null
  if (!file) return false
  try {
    return (await fs.stat(file)).isFile()
  } catch {
    return false
  }
}

// a file name that is safe on every file system, keeping what the team called its music
export function safeName (name: string) {
  const extension = extname(name).toLowerCase()
  const base = name.slice(0, name.length - extname(name).length)
    .normalize('NFKD').replace(/[^\w\-. ]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)
  return `${base || 'musik'}${extension}`
}

function musicDir (tournamentId: string) {
  return join(MUSIC_FOLDER, tournamentId)
}

const UUID = /^[0-9a-f-]{36}$/i

// performanceId -> relative path of its music file
export async function listMusic (tournamentId: string): Promise<{ [performanceId: string]: string }> {
  const result: { [performanceId: string]: string } = {}
  if (!UUID.test(tournamentId)) return result
  const dir = resolveSound(musicDir(tournamentId))
  if (!dir) return result
  let names: string[] = []
  try {
    names = await fs.readdir(dir)
  } catch {
    return result
  }
  for (const name of names.sort()) {
    const [performanceId] = name.split('__')
    if (UUID.test(performanceId) && isAudioFile(name)) result[performanceId] = join(musicDir(tournamentId), name)
  }
  return result
}

export async function removeMusic (tournamentId: string, performanceId: string) {
  const existing = (await listMusic(tournamentId))[performanceId]
  const file = existing ? resolveSound(existing) : null
  if (file) await fs.unlink(file)
  return !!file
}

// writes an upload below the sounds folder; `replace` removes what the new file takes the place of (only called
// once the upload is complete, so a failed upload keeps what was there)
async function store (relative: string, body: Readable, replace: () => Promise<unknown>): Promise<string> {
  const file = resolveSound(relative)
  if (!file) throw new Error('invalid file name')
  await fs.mkdir(resolve(file, '..'), { recursive: true })
  const temporary = `${file}.upload`
  let received = 0
  body.on('data', (chunk: Buffer) => {
    received += chunk.length
    if (received > MAX_UPLOAD_BYTES) body.destroy(new Error(`file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`))
  })
  try {
    await pipeline(body, createWriteStream(temporary))
    if (received === 0) throw new Error('empty file')
    await replace()
    await fs.rename(temporary, file)
  } catch (error) {
    await fs.unlink(temporary).catch(() => undefined)
    throw error
  }
  return relative
}

function checkAudioName (originalName: string) {
  if (!isAudioFile(originalName)) throw new Error(`not a sound file: ${originalName} (${Object.keys(CONTENT_TYPES).join(', ')})`)
}

// stores the uploaded file (replacing an earlier one of the performance); returns its relative path
export async function saveMusic (tournamentId: string, performanceId: string, originalName: string, body: Readable): Promise<string> {
  if (!UUID.test(tournamentId) || !UUID.test(performanceId)) throw new Error('unknown tournament or performance')
  checkAudioName(originalName)
  const relative = join(musicDir(tournamentId), `${performanceId}__${safeName(originalName)}`)
  return store(relative, body, () => removeMusic(tournamentId, performanceId))
}

// The sound files in the jingle folder that stand for the record jingle: "record.mp3" put there by hand or
// "record__<name>.mp3" from an upload.
async function recordJingles (): Promise<string[]> {
  const dir = resolveSound(JINGLE_FOLDER)
  if (!dir) return []
  try {
    const names = await fs.readdir(dir)
    return names.filter(name => RECORD_JINGLE_NAME.test(name) && isAudioFile(name)).sort().map(name => join(JINGLE_FOLDER, name))
  } catch {
    return []
  }
}

// relative path of the jingle for a new record, null: none set (the dashboard plays its built-in fanfare)
export async function getJingle (): Promise<string | null> {
  return (await recordJingles())[0] ?? null
}

// back to the built-in fanfare
export async function removeJingle () {
  const files = await recordJingles()
  for (const relative of files) {
    const file = resolveSound(relative)
    if (file) await fs.unlink(file)
  }
  return files.length > 0
}

// stores the uploaded file as the record jingle (replacing an earlier one); returns its relative path
export async function saveJingle (originalName: string, body: Readable): Promise<string> {
  checkAudioName(originalName)
  return store(join(JINGLE_FOLDER, `${RECORD_JINGLE}__${safeName(originalName)}`), body, removeJingle)
}

// ---------- jingles and everything else in the sounds folder ----------

export interface SoundFile {
  // relative path below the sounds folder
  file: string
  // what to call it: the file name without its extension
  name: string
}

export interface SoundLibrary {
  // the jingle folder (without the record jingle)
  jingles: SoundFile[]
  // the other folders of the sounds folder with their sound files ('' for files directly in it), without the
  // music of the teams
  folders: { name: string, files: SoundFile[] }[]
}

const LIBRARY_DEPTH = 4
const LIBRARY_MAX_FILES = 500

function displayName (path: string) {
  return path.slice(0, path.length - extname(path).length).split(sep).join(' / ')
}

// sound files below a folder of the sounds folder, sub folders included, sorted by name
async function soundFilesIn (folder: string, depth: number, found: string[] = []): Promise<string[]> {
  const dir = folder ? resolveSound(folder) : soundsDir()
  if (!dir || depth < 0) return found
  let entries: import('fs').Dirent[] = []
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return found
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  for (const entry of entries) {
    if (entry.name.startsWith('.') || found.length >= LIBRARY_MAX_FILES) continue
    const relative = folder ? join(folder, entry.name) : entry.name
    // follow links: the sounds folder may point to folders somewhere else
    let stat
    try {
      stat = await fs.stat(resolve(dir, entry.name))
    } catch {
      continue
    }
    if (stat.isFile() && isAudioFile(entry.name)) found.push(relative)
    else if (stat.isDirectory() && folder) await soundFilesIn(relative, depth - 1, found)
  }
  return found
}

// what the jingle board can play
export async function listLibrary (): Promise<SoundLibrary> {
  const jingles = (await soundFilesIn(JINGLE_FOLDER, 0))
    .filter(file => !RECORD_JINGLE_NAME.test(file.slice(JINGLE_FOLDER.length + 1)))
    .map(file => ({ file, name: displayName(file.slice(JINGLE_FOLDER.length + 1)) }))
  const folders: SoundLibrary['folders'] = []
  let names: import('fs').Dirent[] = []
  try {
    names = await fs.readdir(soundsDir(), { withFileTypes: true })
  } catch {
    return { jingles, folders }
  }
  const root = (await soundFilesIn('', 0)).map(file => ({ file, name: displayName(file) }))
  if (root.length) folders.push({ name: '', files: root })
  for (const entry of names.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    if (entry.name.startsWith('.') || entry.name === MUSIC_FOLDER || entry.name === JINGLE_FOLDER) continue
    const files = (await soundFilesIn(entry.name, LIBRARY_DEPTH)).map(file => ({ file, name: displayName(file.slice(entry.name.length + 1)) }))
    if (files.length) folders.push({ name: entry.name, files })
  }
  return { jingles, folders }
}

// stores an uploaded jingle in the jingle folder (a jingle of the same name is replaced); returns its relative path
export async function saveJingleFile (originalName: string, body: Readable): Promise<string> {
  checkAudioName(originalName)
  const name = safeName(originalName)
  // "record…" stands for the record jingle
  const relative = join(JINGLE_FOLDER, RECORD_JINGLE_NAME.test(name) ? `jingle ${name}` : name)
  return store(relative, body, async () => undefined)
}

// removes a jingle of the jingle folder (not the record jingle, nothing outside of the folder)
export async function removeJingleFile (relativePath: string) {
  const file = resolveSound(relativePath)
  const dir = resolveSound(JINGLE_FOLDER)
  if (!file || !dir || resolve(file, '..') !== dir || !isAudioFile(file) || RECORD_JINGLE_NAME.test(file.slice(dir.length + 1))) return false
  try {
    await fs.unlink(file)
    return true
  } catch {
    return false
  }
}

export async function statSound (relativePath: string) {
  const file = resolveSound(relativePath)
  if (!file || !isAudioFile(file)) return null
  try {
    const stat = await fs.stat(file)
    return stat.isFile() ? { file, size: stat.size } : null
  } catch {
    return null
  }
}

export function readSound (file: string, range?: { start: number, end: number }) {
  return createReadStream(file, range)
}
