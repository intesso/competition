import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { crc32, createZip, readZip } from './zip'

const text = 'Kategorie,Sprünge\r\nü21,327\r\n'.repeat(200)
const files = [
  { name: 'package.json', data: '{"name":"Example Cup"}' },
  { name: 'plan/Tournament.csv', data: text },
  { name: 'sound/übung 1.bin', data: Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) % 256)) },
  { name: 'empty.txt', data: '' }
]

describe('zip files', () => {
  test('the checksum is the one of zip', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xCBF43926)
    expect(crc32(Buffer.alloc(0))).toBe(0)
  })

  test('what is written is read back, text deflated and noise stored', () => {
    const zip = createZip(files, new Date(2026, 10, 29, 12, 0, 0))
    expect(zip.length).toBeLessThan(text.length)
    const back = readZip(zip)
    expect(back.map(e => e.name)).toEqual(files.map(f => f.name))
    expect(back[1].data.toString('utf8')).toBe(text)
    expect(back[2].data.equals(files[2].data as Buffer)).toBe(true)
    expect(back[3].data).toHaveLength(0)
  })

  test('paths that leave the archive and double names are refused', () => {
    expect(() => createZip([{ name: '../outside.txt', data: 'x' }])).toThrow('not a path for a zip file')
    expect(() => createZip([{ name: '/absolute.txt', data: 'x' }])).toThrow('not a path for a zip file')
    expect(() => createZip([{ name: 'a.txt', data: 'x' }, { name: 'a.txt', data: 'y' }])).toThrow('twice in the zip file')
  })

  test('what is not a zip file, is damaged or too large is refused', () => {
    expect(() => readZip(Buffer.from('this is not a zip file at all'))).toThrow('not a zip file')
    const zip = createZip(files)
    // a byte of the first file (after its header of 30 bytes and its name)
    const damaged = Buffer.from(zip)
    damaged[30 + 'package.json'.length + 3] ^= 0xFF
    expect(() => readZip(damaged)).toThrow()
    expect(() => readZip(zip, { maxBytes: 1000 })).toThrow('larger than')
    expect(() => readZip(zip, { maxEntries: 2 })).toThrow('more than 2 files')
  })

  // the zip tools of the system, where there are some: other programs read our files and we read theirs
  const hasTools = (() => {
    try {
      execFileSync('unzip', ['-v'], { stdio: 'ignore' })
      execFileSync('zip', ['-v'], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  })()
  const withTools = hasTools ? test : test.skip

  withTools('unzip reads what is written here, and what zip writes is read here', () => {
    const dir = mkdtempSync(join(tmpdir(), 'competition-zip-'))
    try {
      writeFileSync(join(dir, 'ours.zip'), createZip(files))
      expect(execFileSync('unzip', ['-t', join(dir, 'ours.zip')]).toString()).toContain('No errors detected')
      expect(execFileSync('unzip', ['-p', join(dir, 'ours.zip'), 'plan/Tournament.csv']).toString('utf8')).toBe(text)

      writeFileSync(join(dir, 'plan.csv'), text)
      writeFileSync(join(dir, 'small.txt'), 'x')
      execFileSync('zip', ['-q', 'theirs.zip', 'plan.csv', 'small.txt'], { cwd: dir })
      const back = readZip(readFileSync(join(dir, 'theirs.zip')))
      expect(back.map(e => e.name)).toEqual(['plan.csv', 'small.txt'])
      expect(back[0].data.toString('utf8')).toBe(text)
      expect(back[1].data.toString('utf8')).toBe('x')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
