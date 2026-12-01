import Router from 'koa-router'
import { applicationContext } from '../../applicationContext'
import { respondWith } from '../lib/common'
import { readBody } from '../lib/http'
import { JudgingInput, ScheduleInput } from './interfaces'

export const registrationController = new Router()

// the music of a whole competition comes with the registrations
const MAX_BYTES = 2 * 1024 * 1024 * 1024

const csv = async (ctx: Router.RouterContext, name: string, text: Promise<string | null>) => {
  const content = await text
  if (content === null) {
    ctx.status = 404
    return
  }
  ctx.set('Content-Type', 'text/csv; charset=utf-8')
  ctx.set('Content-Disposition', `attachment; filename="${name}"`)
  // the mark tells a spreadsheet that the file is UTF-8
  ctx.body = `\uFEFF${content}`
}

// The registrations of the clubs for a tournament (see registration/service.ts).
// The uploads are the file as it is: registration.json of the portal, or the zip file with the music
// (Content-Type application/octet-stream).
registrationController
  .get('/:tournamentId', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.getState(ctx.params.tournamentId))
  })
  // what the file holds and what reading it would change; nothing is changed
  .post('/:tournamentId/preview', (ctx) => {
    return respondWith(ctx, async () => applicationContext.registration.preview(ctx.params.tournamentId, await readBody(ctx.req, MAX_BYTES)))
  })
  .post('/:tournamentId/read', (ctx) => {
    return respondWith(ctx, async () => applicationContext.registration.read(ctx.params.tournamentId, await readBody(ctx.req, MAX_BYTES)))
  })
  // which category each part of a discipline is, and the first start number of each group
  .put('/:tournamentId/mapping', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.saveMapping(ctx.params.tournamentId, (ctx.request.body as { groups: [] })?.groups))
  })
  // numbers the teams that have no start number; ?renumber=true: every team anew
  .post('/:tournamentId/start-numbers', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.assignStartNumbers(ctx.params.tournamentId, ctx.query.renumber === 'true'))
  })
  // a suggestion for slots and fields: the settings, what a suggestion would do to the plan, and doing it.
  // The body: { settings: ScheduleSettings, mode: "all" | "open" } (see registration/schedule.ts)
  .get('/:tournamentId/schedule', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.getSchedule(ctx.params.tournamentId))
  })
  .post('/:tournamentId/schedule/preview', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.suggestSchedule(ctx.params.tournamentId, ctx.request.body as ScheduleInput, false))
  })
  .post('/:tournamentId/schedule/apply', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.suggestSchedule(ctx.params.tournamentId, ctx.request.body as ScheduleInput, true))
  })
  // a suggestion for the judges of the starts that are planned: the settings, the suggestion, and applying it.
  // The body: { settings: { devices, buffer }, panels: PanelSeat[][] } (see registration/judges.ts)
  .get('/:tournamentId/judging', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.getJudging(ctx.params.tournamentId))
  })
  .post('/:tournamentId/judging/preview', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.suggestJudging(ctx.params.tournamentId, ctx.request.body as JudgingInput, false))
  })
  .post('/:tournamentId/judging/apply', (ctx) => {
    return respondWith(ctx, () => applicationContext.registration.suggestJudging(ctx.params.tournamentId, ctx.request.body as JudgingInput, true))
  })
  .post('/:tournamentId/music', (ctx) => {
    return respondWith(ctx, async () => ({ attached: await applicationContext.registration.attachMusic(ctx.params.tournamentId) }))
  })
  // the starts as a plan file to fill in (read back under /admin/plan)
  .get('/:tournamentId/plan-template.csv', ctx => csv(ctx, 'plan-template.csv', applicationContext.registration.planTemplateCsv(ctx.params.tournamentId)))
  .get('/:tournamentId/participants.csv', ctx => csv(ctx, 'participants.csv', applicationContext.registration.participantsCsv(ctx.params.tournamentId)))
  .get('/:tournamentId/judges.csv', ctx => csv(ctx, 'judges.csv', applicationContext.registration.judgesCsv(ctx.params.tournamentId)))
