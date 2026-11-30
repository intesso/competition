import { createApp } from './app.ts'
import { config } from './config.ts'
import { pool, setupDatabase } from './db.ts'

await setupDatabase()
const server = createApp().listen(config.port)
console.log(`${config.portalName}: listening on port ${config.port}, opened at ${config.publicUrl}`)
if (!config.organisers.length) console.log('no organiser is set (PORTAL_ORGANISERS): nobody can manage clubs and competitions')
if (!config.smtpUrl) console.log('SMTP_URL is not set: e-mails are not sent, the login links are written to this log')

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.close()
    pool.end().catch(() => undefined)
  })
}
