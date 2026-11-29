import { ParameterizedContext } from 'koa'
import Router from 'koa-router'
import { applicationContext } from '../../applicationContext'
import { getBodyParser, respondWith } from '../lib/common'
import { LiveDisplayConfig, LiveJudgeInput, LiveSlotView } from './interfaces'

export const liveController = new Router()

const KEEP_ALIVE_MS = 20000

liveController
  .use(getBodyParser())
  // judge device: interim state of the judgement on its screen (memory only, nothing is stored)
  .post('/:tournamentId/state', (ctx) => {
    return respondWith(ctx, () => applicationContext.live.setJudgeState(ctx.params.tournamentId, ctx.request.body as unknown as LiveJudgeInput))
  })
  // current slot: state of every planned judge + live preview of the points
  .get('/:tournamentId', (ctx) => {
    return respondWith(ctx, () => applicationContext.live.getSlotView(ctx.params.tournamentId))
  })
  // the same view as a stream (Server-Sent Events): one message per change
  .get('/:tournamentId/events', async (ctx) => {
    const tournamentId = ctx.params.tournamentId
    const first = await applicationContext.live.getSlotView(tournamentId)
    // ?device=<id of the browser tab>, &sound=1 for a sound desk (it plays the sound commands of the others)
    const device = String(ctx.query.device || '').slice(0, 100)
    streamEvents<LiveSlotView>(ctx, first, (send) => applicationContext.live.subscribe(tournamentId, send, { device, desk: ctx.query.sound === '1' }))
  })
  // sound: a device tells what it plays: { device, playback } (playback null: nothing any more)
  .post('/:tournamentId/playback', (ctx) => {
    const body = (ctx.request.body || {}) as { device?: string, playback?: unknown }
    return respondWith(ctx, async () => ({ ok: applicationContext.live.reportPlayback(ctx.params.tournamentId, String(body.device || ''), body.playback) }))
  })
  // sound: a command for the sound desks, from a device that does not play itself:
  // { action: 'play', item } | { action: 'pause' | 'resume' | 'stop' | 'seek' | 'record' | 'recordStop', positionSeconds?, fadeMs? }
  .post('/:tournamentId/sound', (ctx) => {
    return respondWith(ctx, async () => {
      const result = applicationContext.live.soundCommand(ctx.params.tournamentId, ctx.request.body)
      if (!result.command) throw new Error('not a sound command')
      return result
    })
  })
  // timed run of the current slot: { action: 'start', trackPositionSeconds } when the sound track plays, { action: 'stop' }
  .post('/:tournamentId/run', (ctx) => {
    const body = (ctx.request.body || {}) as { action?: string, trackPositionSeconds?: number }
    return respondWith(ctx, async () => {
      if (body.action === 'start') return { run: await applicationContext.live.startRun(ctx.params.tournamentId, body.trackPositionSeconds as number), serverTime: Date.now() }
      if (body.action === 'stop') return { stopped: await applicationContext.live.stopRun(ctx.params.tournamentId), serverTime: Date.now() }
      throw new Error('action must be start or stop')
    })
  })
  // celebrate a new record on all public displays: { recordKey } (key of the new record, "demo" for a
  // made up one), or { stop: true }
  .post('/:tournamentId/celebrate', (ctx) => {
    const body = (ctx.request.body || {}) as { recordKey?: string, stop?: boolean }
    return respondWith(ctx, async () => {
      if (body.stop) {
        applicationContext.live.stopCelebration(ctx.params.tournamentId)
        return { celebration: null, serverTime: Date.now() }
      }
      const celebration = await applicationContext.live.celebrate(ctx.params.tournamentId, String(body.recordKey || ''))
      return { celebration, serverTime: Date.now() }
    })
  })
  // public displays (beamers): which display shows which fields
  .get('/:tournamentId/displays', (ctx) => {
    return respondWith(ctx, () => applicationContext.live.listDisplays(ctx.params.tournamentId))
  })
  .put('/:tournamentId/displays', (ctx) => {
    return respondWith(ctx, () => applicationContext.live.saveDisplays(ctx.params.tournamentId, ctx.request.body as unknown as LiveDisplayConfig[]))
  })
  // which screen the displays show per judging rule (see screens.ts); PUT body: { judgingRuleId: screen }
  .get('/:tournamentId/screens', (ctx) => {
    return respondWith(ctx, () => applicationContext.live.listScreens(ctx.params.tournamentId))
  })
  .put('/:tournamentId/screens', (ctx) => {
    return respondWith(ctx, () => applicationContext.live.saveScreens(ctx.params.tournamentId, ctx.request.body as unknown as { [judgingRuleId: string]: string }))
  })
  // what one display shows: combined scores and tempo of its fields, nothing about single judges.
  // displayKey "all" (or one that is not set up) shows every field of the slot.
  .get('/:tournamentId/displays/:displayKey/view', (ctx) => {
    return respondWith(ctx, () => applicationContext.live.getDisplayView(ctx.params.tournamentId, ctx.params.displayKey))
  })
  .get('/:tournamentId/displays/:displayKey/events', async (ctx) => {
    const { tournamentId, displayKey } = ctx.params
    const first = await applicationContext.live.getDisplayView(tournamentId, displayKey)
    streamEvents(ctx, first, (send) => applicationContext.live.subscribeDisplay(tournamentId, displayKey, send))
  })

// Server-Sent Events: the current view first, then one message per change.
function streamEvents<T> (ctx: ParameterizedContext, first: T | null, subscribe: (send: (view: T) => void) => () => void) {
  // answer on the raw response: drop what earlier middleware prepared (app.ts sets index.html as default body)
  const prepared = ctx.body as { destroy?: () => void } | null
  if (prepared && typeof prepared.destroy === 'function') prepared.destroy()
  ctx.respond = false
  const res = ctx.res
  res.removeHeader('Content-Length')
  res.removeHeader('Last-Modified')
  res.removeHeader('Cache-Control')
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  // serverTime lets the receiver follow timed runs with the clock of the server
  const send = (view: T | null) => { if (view) res.write(`data: ${JSON.stringify({ ...view, serverTime: Date.now() })}\n\n`) }
  res.write('retry: 1000\n\n')
  send(first)

  const unsubscribe = subscribe(send)
  const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), KEEP_ALIVE_MS)
  ctx.req.on('close', () => {
    clearInterval(keepAlive)
    unsubscribe()
  })
}
