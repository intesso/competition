// Writing and reading zip files (event package, snapshot, registrations with music), with what Node brings along:
// no dependency. One file without imports of the project, used by the scoring backend and the portal.
// Supported: files stored or deflated, names in UTF-8. Not supported: zip64 (files of 4 GB and more, more than
// 65535 entries), encryption, archives over several disks.
import { deflateRawSync, inflateRawSync } from 'zlib'

export interface ZipEntry {
  // path inside the archive with forward slashes, e.g. "plan/Tournament.csv"
  name: string
  data: Buffer
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32 (data: Buffer): number {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

const LOCAL_HEADER = 0x04034b50
const CENTRAL_HEADER = 0x02014b50
const END_OF_CENTRAL_DIRECTORY = 0x06054b50
const UTF8_NAMES = 0x0800

function dosDateTime (date: Date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, day }
}

// Writing a zip file piece by piece: add() gives the bytes of one file, end() the directory that closes the
// archive. For archives that are too large to hold at once (music): write every piece as it comes.
export function createZipWriter (date = new Date()) {
  const { time, day } = dosDateTime(date)
  const central: Buffer[] = []
  const names = new Set<string>()
  let offset = 0
  return {
    add (entryName: string, content: Buffer | string): Buffer {
      if (names.size >= 0xFFFF) throw new Error('too many files for a zip file')
      const name = Buffer.from(entryName, 'utf8')
      if (!entryName || entryName.startsWith('/') || entryName.includes('\\') || entryName.split('/').includes('..')) throw new Error(`not a path for a zip file: ${entryName}`)
      if (names.has(entryName)) throw new Error(`twice in the zip file: ${entryName}`)
      names.add(entryName)
      const data = typeof content === 'string' ? Buffer.from(content, 'utf8') : content
      const deflated = deflateRawSync(data)
      // stored when deflating does not make it smaller (sound files)
      const method = deflated.length < data.length ? 8 : 0
      const body = method === 8 ? deflated : data
      if (data.length >= 0xFFFFFFFF || offset + body.length >= 0xFFFFFFFF) throw new Error('too large for a zip file')
      const crc = crc32(data)

      const local = Buffer.alloc(30)
      local.writeUInt32LE(LOCAL_HEADER, 0)
      local.writeUInt16LE(20, 4) // version needed
      local.writeUInt16LE(UTF8_NAMES, 6)
      local.writeUInt16LE(method, 8)
      local.writeUInt16LE(time, 10)
      local.writeUInt16LE(day, 12)
      local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(body.length, 18)
      local.writeUInt32LE(data.length, 22)
      local.writeUInt16LE(name.length, 26)
      local.writeUInt16LE(0, 28)

      const header = Buffer.alloc(46)
      header.writeUInt32LE(CENTRAL_HEADER, 0)
      header.writeUInt16LE(20, 4) // version made by
      header.writeUInt16LE(20, 6) // version needed
      header.writeUInt16LE(UTF8_NAMES, 8)
      header.writeUInt16LE(method, 10)
      header.writeUInt16LE(time, 12)
      header.writeUInt16LE(day, 14)
      header.writeUInt32LE(crc, 16)
      header.writeUInt32LE(body.length, 20)
      header.writeUInt32LE(data.length, 24)
      header.writeUInt16LE(name.length, 28)
      header.writeUInt32LE(offset, 42)
      central.push(header, name)
      offset += local.length + name.length + body.length
      return Buffer.concat([local, name, body])
    },
    end (): Buffer {
      const directory = Buffer.concat(central)
      const end = Buffer.alloc(22)
      end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY, 0)
      end.writeUInt16LE(names.size, 8)
      end.writeUInt16LE(names.size, 10)
      end.writeUInt32LE(directory.length, 12)
      end.writeUInt32LE(offset, 16)
      return Buffer.concat([directory, end])
    }
  }
}

export function createZip (entries: { name: string, data: Buffer | string }[], date = new Date()): Buffer {
  if (entries.length > 0xFFFF) throw new Error('too many files for a zip file')
  const writer = createZipWriter(date)
  return Buffer.concat([...entries.map(entry => writer.add(entry.name, entry.data)), writer.end()])
}

export interface ReadZipOptions {
  // more than this is refused, so a small file cannot fill the memory (default 1 GB and 20000 files)
  maxBytes?: number
  maxEntries?: number
}

// The files of a zip file (folders are left out).
export function readZip (zip: Buffer, options: ReadZipOptions = {}): ZipEntry[] {
  const maxBytes = options.maxBytes ?? 1024 * 1024 * 1024
  const maxEntries = options.maxEntries ?? 20000
  // the end record is at the end, after it only a comment of at most 65535 bytes
  let end = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xFFFF); i--) {
    if (zip.readUInt32LE(i) === END_OF_CENTRAL_DIRECTORY) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('not a zip file')
  const count = zip.readUInt16LE(end + 10)
  const directorySize = zip.readUInt32LE(end + 12)
  const directoryOffset = zip.readUInt32LE(end + 16)
  if (count === 0xFFFF || directoryOffset === 0xFFFFFFFF) throw new Error('zip64 files are not supported')
  if (count > maxEntries) throw new Error(`the zip file holds more than ${maxEntries} files`)
  if (directoryOffset + directorySize > end) throw new Error('the zip file is damaged')

  const entries: ZipEntry[] = []
  let total = 0
  let position = directoryOffset
  for (let i = 0; i < count; i++) {
    if (position + 46 > end || zip.readUInt32LE(position) !== CENTRAL_HEADER) throw new Error('the zip file is damaged')
    const flags = zip.readUInt16LE(position + 8)
    const method = zip.readUInt16LE(position + 10)
    const crc = zip.readUInt32LE(position + 16)
    const compressedSize = zip.readUInt32LE(position + 20)
    const size = zip.readUInt32LE(position + 24)
    const nameLength = zip.readUInt16LE(position + 28)
    const extraLength = zip.readUInt16LE(position + 30)
    const commentLength = zip.readUInt16LE(position + 32)
    const localOffset = zip.readUInt32LE(position + 42)
    const name = zip.subarray(position + 46, position + 46 + nameLength).toString('utf8')
    position += 46 + nameLength + extraLength + commentLength

    if (flags & 1) throw new Error(`${name} is encrypted`)
    if (name.endsWith('/')) continue
    if (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..')) throw new Error(`not a path of a zip file: ${name}`)
    if (method !== 0 && method !== 8) throw new Error(`${name}: compression method ${method} is not supported`)
    total += size
    if (total > maxBytes) throw new Error(`the files of the zip file are larger than ${Math.round(maxBytes / 1024 / 1024)} MB`)
    if (localOffset + 30 > zip.length || zip.readUInt32LE(localOffset) !== LOCAL_HEADER) throw new Error('the zip file is damaged')
    const start = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28)
    if (start + compressedSize > zip.length) throw new Error('the zip file is damaged')
    const body = zip.subarray(start, start + compressedSize)
    const data = method === 8 ? inflateRawSync(body, { maxOutputLength: size + 1 }) : Buffer.from(body)
    if (data.length !== size || crc32(data) !== crc) throw new Error(`${name} is damaged`)
    entries.push({ name, data })
  }
  return entries
}
