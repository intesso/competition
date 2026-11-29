// Snapshots of the whole database (see snapshot.ts): written to a folder and sent to a spare computer after
// every slot, so that one computer failing does not stop the competition.
//
// Settings (backend/.env or the environment of the container):
//   SNAPSHOT_DIR=./backup/snapshots     the folder snapshots are written to; not set: none are written
//   SNAPSHOT_KEEP=50                    how many files are kept in it
//   SPARE_SERVER=http://192.168.77.22:8080   the spare computer every snapshot is sent to; not set: none
//   ACCEPT_SNAPSHOTS=true               on the spare computer: a snapshot may replace its database
//   COMPUTER_NAME=main                  how this computer is called in snapshots and on the backup page
import axios from 'axios'
import { promises as fs } from 'fs'
import { hostname } from 'os'
import { join, resolve } from 'path'
import { IGetApplicationContext } from '../../applicationContext'
import { ISnapshotContext, SnapshotRun, SnapshotStatus } from './interfaces'
import { changedSinceRestore, createSnapshot, findSnapshotState, restoreSnapshot } from './snapshot'

const FILE_NAME = /^competition-[\w-]+\.snapshot\.zip$/

export class SnapshotNotAccepted extends Error {}

// the name of this computer on the backup page and in its snapshots (in a container the host name says nothing)
const computerName = () => (process.env.COMPUTER_NAME || '').trim() || hostname()
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const two = (n: number) => String(n).padStart(2, '0')
function fileName (date: Date, label: string) {
  const stamp = `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
  return `competition-${stamp}-${label.replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '') || 'snapshot'}.snapshot.zip`
}

export class SnapshotService implements ISnapshotContext {
  getApplicationContext
  // one after the other: a snapshot is not made while another one is made or restored
  private queue: Promise<unknown> = Promise.resolve()
  private active = 0
  // snapshots after a slot that have not started yet (one is enough: it holds every change before its start)
  private waiting = 0
  private last: SnapshotRun | null = null

  constructor (getApplicationContext: IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  private directory () {
    const value = (process.env.SNAPSHOT_DIR || '').trim()
    return value ? resolve(value) : null
  }

  private keep () {
    const value = parseInt(process.env.SNAPSHOT_KEEP || '')
    return Number.isFinite(value) && value > 0 ? value : 50
  }

  private spare () {
    const value = (process.env.SPARE_SERVER || '').trim().replace(/\/+$/, '')
    return value || null
  }

  private acceptsSnapshots () {
    return process.env.ACCEPT_SNAPSHOTS === 'true'
  }

  private enqueue<T> (task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      this.active++
      try {
        return await task()
      } finally {
        this.active--
      }
    })
    this.queue = run.catch(() => undefined)
    return run
  }

  private async listFiles (directory: string) {
    let names: string[] = []
    try {
      names = (await fs.readdir(directory)).filter(name => FILE_NAME.test(name))
    } catch (error) {
      return []
    }
    const files = await Promise.all(names.map(async (name) => {
      const stat = await fs.stat(join(directory, name))
      return { name, bytes: stat.size, modifiedAt: stat.mtime.toISOString() }
    }))
    // the newest first (the name starts with the time)
    return files.sort((a, b) => b.name.localeCompare(a.name))
  }

  async getStatus (): Promise<SnapshotStatus> {
    const directory = this.directory()
    const state = await findSnapshotState()
    return {
      source: computerName(),
      directory,
      keep: this.keep(),
      spare: this.spare(),
      acceptsSnapshots: this.acceptsSnapshots(),
      running: this.active > 0,
      last: this.last,
      lastRestore: state ? { restoredAt: state.restoredAt, snapshotCreatedAt: state.snapshotCreatedAt, reason: state.reason, source: state.source, changedSince: await changedSinceRestore(state) } : null,
      files: directory ? await this.listFiles(directory) : []
    }
  }

  create (reason: string, label: string, options: { force?: boolean } = {}): Promise<SnapshotRun> {
    return this.enqueue(() => this.run(reason, label, options.force === true))
  }

  private async run (reason: string, label: string, force: boolean): Promise<SnapshotRun> {
    const now = new Date()
    const run: SnapshotRun = { at: now.toISOString(), reason, file: null, bytes: 0, rows: 0, error: null, spare: 'none', spareError: null }
    try {
      const { zip, manifest } = await createSnapshot(reason, computerName())
      run.bytes = zip.length
      run.rows = manifest.tables.reduce((sum, t) => sum + t.rows, 0)
      const directory = this.directory()
      if (directory) {
        try {
          await fs.mkdir(directory, { recursive: true })
          const name = fileName(now, label)
          // written under another name first: a file with the final name is complete
          await fs.writeFile(join(directory, `${name}.part`), zip)
          await fs.rename(join(directory, `${name}.part`), join(directory, name))
          run.file = name
          for (const old of (await this.listFiles(directory)).slice(this.keep())) await fs.unlink(join(directory, old.name)).catch(() => undefined)
        } catch (error) {
          run.error = `the snapshot could not be written to ${directory}: ${message(error)}`
        }
      }
      const spare = this.spare()
      if (spare) {
        try {
          await axios.post(`${spare}/api/snapshots/restore${force ? '?force=true' : ''}`, zip, { headers: { 'Content-Type': 'application/zip' }, maxBodyLength: Infinity, maxContentLength: Infinity, timeout: 20000 })
          run.spare = 'ok'
        } catch (error) {
          const response = axios.isAxiosError(error) ? error.response : undefined
          run.spare = response?.status === 409 ? 'refused' : 'failed'
          const told = (response?.data as { error?: { message?: string } } | undefined)?.error?.message
          run.spareError = told || message(error)
        }
      }
    } catch (error) {
      run.error = message(error)
    }
    if (run.error || run.spareError) console.error('snapshot:', run.reason, run.error ?? '', run.spareError ?? '')
    else console.log(`snapshot: ${run.reason}, ${run.rows} rows, ${run.bytes} bytes${run.file ? `, ${run.file}` : ''}${run.spare === 'ok' ? ', taken over by the spare computer' : ''}`)
    this.last = run
    return run
  }

  async download () {
    const now = new Date()
    const { zip } = await this.enqueue(() => createSnapshot('download', computerName()))
    return { fileName: fileName(now, 'download'), zip }
  }

  async readFile (name: string) {
    const directory = this.directory()
    if (!directory || !FILE_NAME.test(name)) return null
    try {
      return await fs.readFile(join(directory, name))
    } catch (error) {
      return null
    }
  }

  async restore (zip: Buffer, options: { force?: boolean } = {}) {
    if (!this.acceptsSnapshots()) throw new SnapshotNotAccepted('this computer does not accept snapshots: only a computer started with ACCEPT_SNAPSHOTS=true (the spare computer) lets a snapshot replace its data')
    return await this.enqueue(async () => {
      const manifest = await restoreSnapshot(zip, options.force === true)
      // everything that is kept in memory was read from the data that is gone
      this.getApplicationContext().judging.resetDefinitions()
      this.getApplicationContext().live.resetAll()
      console.log(`snapshot restored: ${manifest.reason} of ${manifest.createdAt} from ${manifest.source}`)
      return manifest
    })
  }

  onSlotChanged (tournamentId: string, slotNumber: number) {
    if (!this.directory() && !this.spare()) return
    if (this.waiting > 0) return
    this.waiting++
    this.enqueue(async () => {
      this.waiting--
      const tournament = await this.getApplicationContext().tournament.getTournament(tournamentId).catch(() => null)
      return await this.run(`slot ${slotNumber} · ${tournament?.tournamentName ?? tournamentId}`, `slot-${slotNumber}`, false)
    }).catch(error => console.error('snapshot:', error))
  }
}
