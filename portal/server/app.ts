// The portal as one program: the API under /api and the built pages (web/dist) for everything else.
import Koa from 'koa'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { findViewer, SESSION_COOKIE } from './auth.ts'
import { config, isHttps } from './config.ts'
import { HttpError } from './http.ts'
import { router } from './routes.ts'

const webRoot = resolve(import.meta.dirname, '../web/dist')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' }

export function createApp () {
  const app = new Koa()
  // behind the proxy of the host (https ends there): the address of the caller and the protocol come from its headers
  app.proxy = isHttps()

  app.use(async (ctx, next) => {
    ctx.set('X-Content-Type-Options', 'nosniff')
    ctx.set('X-Frame-Options', 'DENY')
    ctx.set('Referrer-Policy', 'no-referrer')
    // scripts only from the portal itself; styles also inline (the components write them)
    ctx.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
    if (isHttps()) ctx.set('Strict-Transport-Security', 'max-age=31536000')
    try {
      await next()
    } catch (error) {
      if (error instanceof HttpError) {
        ctx.status = error.status
        ctx.body = { error: { message: error.message } }
        return
      }
      // what went wrong inside is for the log, not for the caller
      console.error(`${ctx.method} ${ctx.path}:`, error)
      ctx.status = 500
      ctx.body = { error: { message: 'Das hat nicht geklappt. Bitte später nochmals versuchen.' } }
    }
  })

  app.use(async (ctx, next) => {
    if (!ctx.path.startsWith('/api/')) return await next()
    ctx.set('Cache-Control', 'no-store')
    if (!['GET', 'HEAD'].includes(ctx.method)) {
      // A page of another site cannot send this header without asking first, and the portal never says yes:
      // so a change always comes from a page of the portal itself.
      if (ctx.get('X-Portal') !== '1') throw new HttpError(403, 'Die Anfrage kommt nicht von einer Seite des Portals.')
      const origin = ctx.get('Origin')
      if (isHttps() && origin && origin !== new URL(config.publicUrl).origin) throw new HttpError(403, 'Die Anfrage kommt nicht von einer Seite des Portals.')
    }
    ctx.state.viewer = await findViewer(ctx.cookies.get(SESSION_COOKIE))
    await next()
  })

  app.use(router.routes())
  app.use(router.allowedMethods())

  // the pages: a file of web/dist, and index.html for every address of the page itself
  app.use(async (ctx) => {
    if (ctx.path.startsWith('/api/')) {
      ctx.status = 404
      ctx.body = { error: { message: 'Nicht gefunden.' } }
      return
    }
    if (!['GET', 'HEAD'].includes(ctx.method)) return
    if (!existsSync(webRoot)) {
      ctx.status = 503
      ctx.body = 'The pages are not built yet: npm run build'
      return
    }
    let path = '/'
    try {
      path = decodeURIComponent(ctx.path)
    } catch {
      // an address that cannot be read is answered with the page itself
    }
    let file = join(webRoot, normalize(path))
    // nothing outside of web/dist
    if (!file.startsWith(webRoot + sep)) file = join(webRoot, 'index.html')
    const info = await stat(file).catch(() => null)
    if (!info || !info.isFile()) file = join(webRoot, 'index.html')
    const type = extname(file)
    ctx.set('Content-Type', TYPES[type] ?? 'application/octet-stream')
    // files with a hash in their name never change; index.html is always asked for again
    ctx.set('Cache-Control', file.includes(`${join(webRoot, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache')
    ctx.body = await readFile(file)
  })

  return app
}
