import Router from 'koa-router'
import { applicationContext } from '../../applicationContext'
import { getBodyParser, respondWith } from '../lib/common'
import { ConfirmRecordInput } from './interfaces'

export const recordController = new Router()

recordController
  .use(getBodyParser())
  // all records (master data + confirmed in tournaments), `current` marks the valid record
  .get('/', (ctx) => {
    return respondWith(ctx, () => applicationContext.records.listRecords())
  })
  // records broken in a tournament (live, from the category points)
  .get('/tournaments/:tournamentId/new', (ctx) => {
    return respondWith(ctx, () => applicationContext.records.listNewRecords(ctx.params.tournamentId))
  })
  // confirm a broken record: { performanceId, recordGroup }
  .post('/tournaments/:tournamentId/confirm', (ctx) => {
    return respondWith(ctx, () => applicationContext.records.confirmNewRecord(ctx.params.tournamentId, ctx.request.body as unknown as ConfirmRecordInput))
  })
  .delete('/:id', (ctx) => {
    return respondWith(ctx, () => applicationContext.records.removeConfirmedRecord(ctx.params.id))
  })
