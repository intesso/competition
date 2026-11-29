import Router from 'koa-router'
import { applicationContext } from '../../applicationContext'
import { respondWith } from '../lib/common'
import { readBody } from '../lib/http'
import { SnapshotNotAccepted } from './service'
import { SnapshotRefused } from './snapshot'

export const snapshotController = new Router()

const MAX_SNAPSHOT_BYTES = 1024 * 1024 * 1024

const attachment = (fileName: string) => `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`

// Snapshots of the whole database for the backup folder and the spare computer (see snapshot/service.ts).
snapshotController
  // where snapshots go, the last one, and the files in the snapshot folder
  .get('/', (ctx) => {
    return respondWith(ctx, () => applicationContext.snapshots.getStatus())
  })
  // a snapshot now: into the snapshot folder and to the spare computer.
  // ?force=true: the spare computer takes it even when it was changed since the last one
  .post('/', (ctx) => {
    return respondWith(ctx, () => applicationContext.snapshots.create('manual', 'manual', { force: ctx.query.force === 'true' }))
  })
  // a snapshot of this moment as a zip file
  .get('/download', async (ctx) => {
    const { fileName, zip } = await applicationContext.snapshots.download()
    ctx.set('Content-Type', 'application/zip')
    ctx.set('Content-Disposition', attachment(fileName))
    ctx.body = zip
  })
  // a file of the snapshot folder
  .get('/files/:name', async (ctx) => {
    const zip = await applicationContext.snapshots.readFile(ctx.params.name)
    if (!zip) {
      ctx.status = 404
      return
    }
    ctx.set('Content-Type', 'application/zip')
    ctx.set('Content-Disposition', attachment(ctx.params.name))
    ctx.body = zip
  })
  // The body is a snapshot (Content-Type application/zip): it replaces the database of this computer.
  // 403: this computer does not accept snapshots. 409: it was changed since the last snapshot it took over and
  // keeps its data (?force=true replaces it nevertheless).
  .post('/restore', async (ctx) => {
    try {
      const manifest = await applicationContext.snapshots.restore(await readBody(ctx.req, MAX_SNAPSHOT_BYTES), { force: ctx.query.force === 'true' })
      ctx.body = { restored: true, createdAt: manifest.createdAt, reason: manifest.reason, source: manifest.source, rows: manifest.tables.reduce((sum, t) => sum + t.rows, 0), tournaments: manifest.tournaments }
    } catch (error) {
      console.error(error)
      ctx.status = error instanceof SnapshotNotAccepted ? 403 : error instanceof SnapshotRefused ? 409 : 400
      ctx.body = { error: { message: error instanceof Error ? error.message : String(error) } }
    }
  })
