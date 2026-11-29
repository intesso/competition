import Router from 'koa-router'
import { applicationContext } from '../../applicationContext'
import { getBodyParser, respondWith } from '../lib/common'
import { ConfirmRecordInput, RecordListInput } from './interfaces'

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
  // record lists: name, label of one record ("Schweizer Rekord") and the organisation a list belongs to
  .get('/lists', (ctx) => {
    return respondWith(ctx, () => applicationContext.records.listRecordLists())
  })
  .put('/lists/:id', (ctx) => {
    return respondWith(ctx, () => applicationContext.records.updateRecordList(ctx.params.id, ctx.request.body as unknown as RecordListInput))
  })
  .delete('/:id', (ctx) => {
    return respondWith(ctx, () => applicationContext.records.removeConfirmedRecord(ctx.params.id))
  })
