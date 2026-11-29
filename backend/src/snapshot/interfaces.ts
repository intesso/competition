import { SnapshotManifest } from './snapshot'

// one snapshot made on this computer
export interface SnapshotRun {
  at: string
  reason: string
  // the file in the snapshot folder; null: not written (no folder, or see error)
  file: string | null
  bytes: number
  rows: number
  // what went wrong making or writing it
  error: string | null
  // the spare computer: 'none' there is none, 'ok' it took the snapshot over, 'refused' it is in use itself and
  // keeps its data, 'failed' it could not be reached or could not read the snapshot
  spare: 'none' | 'ok' | 'refused' | 'failed'
  spareError: string | null
}

export interface SnapshotStatus {
  // the name of this computer
  source: string
  // the folder snapshots are written to (SNAPSHOT_DIR); null: none
  directory: string | null
  // how many files are kept in it
  keep: number
  // the address of the spare computer (SPARE_SERVER); null: none
  spare: string | null
  // true: this computer lets a snapshot replace its database (ACCEPT_SNAPSHOTS=true, the spare computer)
  acceptsSnapshots: boolean
  running: boolean
  // the last snapshot made here since the program was started
  last: SnapshotRun | null
  // the last snapshot that replaced the database of this computer
  lastRestore: { restoredAt: string, snapshotCreatedAt: string, reason: string, source: string, changedSince: boolean } | null
  files: { name: string, bytes: number, modifiedAt: string }[]
}

export interface ISnapshotContext {
  getStatus: () => Promise<SnapshotStatus>
  // makes a snapshot, writes it to the snapshot folder and sends it to the spare computer
  // force: the spare computer takes it even when it was changed since the last one
  create: (reason: string, label: string, options?: { force?: boolean }) => Promise<SnapshotRun>
  // a snapshot of this moment as a zip file, written nowhere
  download: () => Promise<{ fileName: string, zip: Buffer }>
  readFile: (name: string) => Promise<Buffer | null>
  // replaces the database of this computer by the snapshot
  restore: (zip: Buffer, options?: { force?: boolean }) => Promise<SnapshotManifest>
  // the queue of a tournament moved to another slot
  onSlotChanged: (tournamentId: string, slotNumber: number) => void
}
