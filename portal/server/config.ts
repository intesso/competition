// The settings of the portal, from the environment (see portal/.env.example).
import { resolve } from 'node:path'

const list = (value: string | undefined) => (value ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)

export const config = {
  port: parseInt(process.env.PORT || '8090'),
  databaseUrl: process.env.DATABASE_URL || 'postgres://portal:portal1234@localhost:5433/portal',
  // the address the people open, e.g. https://portal.example.org: the links in the e-mails start with it
  publicUrl: (process.env.PUBLIC_URL || 'http://localhost:8090').replace(/\/+$/, ''),
  // the e-mail addresses of the organisers: they see every club and manage clubs and competitions
  organisers: list(process.env.PORTAL_ORGANISERS),
  // how e-mails are sent, e.g. smtps://user:password@smtp.example.org; empty: the login link is written to the log
  smtpUrl: process.env.SMTP_URL || '',
  mailFrom: process.env.MAIL_FROM || 'portal@localhost',
  portalName: process.env.PORTAL_NAME || 'Wettkampf-Portal',
  // where the music files are stored
  filesDir: resolve(process.env.FILES_DIR || './data'),
  // only for trying it on a computer of one's own: the login page shows the link instead of sending it
  showLoginLink: process.env.DEV_SHOW_LOGIN_LINK === 'true',
  maxMusicBytes: 40 * 1024 * 1024
}

export const isHttps = () => config.publicUrl.startsWith('https://')
