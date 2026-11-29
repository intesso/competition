import Router from 'koa-router'
import { applicationContext } from '../../applicationContext'
import { respondWith } from '../lib/common'
import { readBody } from '../lib/http'
import { importEventPackage, PackageImportOptions } from './import'

export const eventPackageController = new Router()

// a package with the music of a whole competition can be large; more than this is refused
const MAX_PACKAGE_BYTES = 1024 * 1024 * 1024

const options = (query: { [key: string]: unknown }, apply: boolean): PackageImportOptions => ({
  apply,
  confirmJudgements: query.confirmJudgements === 'true',
  restoreRawPoints: query.restoreRawPoints === 'true',
  restoreSound: query.restoreSound === 'true'
})

// The body is the zip file of an event package (Content-Type application/zip), see eventPackage/import.ts.
// ?restoreRawPoints=true takes the raw points along, ?restoreSound=true the sound files,
// ?confirmJudgements=true allows deleting judgements of performances the package removes.
eventPackageController
  // what the package would change; nothing is changed
  .post('/preview', (ctx) => {
    return respondWith(ctx, async () => (await importEventPackage(applicationContext, await readBody(ctx.req, MAX_PACKAGE_BYTES), options(ctx.query, false))).preview)
  })
  // read the package, completely or not at all
  .post('/import', (ctx) => {
    return respondWith(ctx, async () => await importEventPackage(applicationContext, await readBody(ctx.req, MAX_PACKAGE_BYTES), options(ctx.query, true)))
  })
