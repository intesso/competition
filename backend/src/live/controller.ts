import Router from 'koa-router'
import { applicationContext } from '../../applicationContext'
import { getBodyParser, respondWith } from '../lib/common'
import { LiveJudgeInput, LiveSlotView } from './interfaces'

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
    const send = (view: LiveSlotView | null) => { if (view) res.write(`data: ${JSON.stringify(view)}\n\n`) }
    res.write('retry: 1000\n\n')
    send(first)

    const unsubscribe = applicationContext.live.subscribe(tournamentId, send)
    const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), KEEP_ALIVE_MS)
    ctx.req.on('close', () => {
      clearInterval(keepAlive)
      unsubscribe()
    })
  })
