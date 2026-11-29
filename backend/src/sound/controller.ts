import Router from 'koa-router'
import { applicationContext } from '../../applicationContext'
import { respondWith } from '../lib/common'
import { contentType, getJingle, readSound, removeJingle, removeMusic, saveJingle, saveMusic, statSound } from './files'

export const soundController = new Router()

soundController
  // a sound file below the sounds folder, with range requests (the audio player asks for parts of the file)
  .get('/file', async (ctx) => {
    const sound = await statSound(String(ctx.query.path || ''))
    if (!sound) {
      ctx.status = 404
      ctx.body = { error: 'sound file not found' }
      return
    }
    ctx.type = contentType(sound.file)
    ctx.set('Accept-Ranges', 'bytes')
    ctx.set('Cache-Control', 'no-cache')
    const range = /^bytes=(\d*)-(\d*)$/.exec(ctx.get('Range') || '')
    if (range && (range[1] || range[2])) {
      // "a-b", "a-" (from a to the end) or "-n" (the last n bytes)
      const start = range[1] ? parseInt(range[1]) : Math.max(0, sound.size - parseInt(range[2]))
      const end = range[1] && range[2] ? Math.min(parseInt(range[2]), sound.size - 1) : sound.size - 1
      if (start > end || start >= sound.size) {
        ctx.status = 416
        ctx.set('Content-Range', `bytes */${sound.size}`)
        ctx.body = ''
        return
      }
      ctx.status = 206
      ctx.set('Content-Range', `bytes ${start}-${end}/${sound.size}`)
      ctx.length = end - start + 1
      ctx.body = readSound(sound.file, { start, end })
      return
    }
    ctx.status = 200
    ctx.length = sound.size
    ctx.body = readSound(sound.file)
  })
  // what can be played for the current slot of the queue
  .get('/tournaments/:tournamentId/slot', (ctx) => {
    return respondWith(ctx, () => applicationContext.sound.getSlotSound(ctx.params.tournamentId))
  })
  // the performances that bring their own music, with what is uploaded
  .get('/tournaments/:tournamentId/music', (ctx) => {
    return respondWith(ctx, () => applicationContext.sound.listMusic(ctx.params.tournamentId))
  })
  // upload the music of a performance: the file is the request body, its name in ?name=
  .put('/tournaments/:tournamentId/music/:performanceId', (ctx) => {
    return respondWith(ctx, async () => {
      const performance = await applicationContext.tournament.getPerformance(ctx.params.performanceId)
      if (!performance || performance.tournamentId !== ctx.params.tournamentId) throw new Error('unknown performance')
      const file = await saveMusic(ctx.params.tournamentId, ctx.params.performanceId, String(ctx.query.name || ''), ctx.req)
      return { file }
    })
  })
  .delete('/tournaments/:tournamentId/music/:performanceId', (ctx) => {
    return respondWith(ctx, () => removeMusic(ctx.params.tournamentId, ctx.params.performanceId))
  })
  // the jingle of a new record: a sound file of the event, or none (file: null) for the built-in fanfare
  .get('/jingle', (ctx) => {
    return respondWith(ctx, async () => ({ file: await getJingle() }))
  })
  // upload a jingle: the file is the request body, its name in ?name=
  .put('/jingle', (ctx) => {
    return respondWith(ctx, async () => ({ file: await saveJingle(String(ctx.query.name || ''), ctx.req) }))
  })
  .delete('/jingle', (ctx) => {
    return respondWith(ctx, () => removeJingle())
  })
