// Login without a password: a link by e-mail that is valid once and for half an hour. It opens a session, which is
// a cookie the scripts of a page cannot read. Of links and sessions only a hash is stored.
import { createHash, randomBytes } from 'node:crypto'
import { config } from './config.ts'
import { query } from './db.ts'
import { sendMail } from './mail.ts'
import type { ContactRole, Viewer } from './access.ts'

export const SESSION_COOKIE = 'portal_session'
const TOKEN_MINUTES = 30
const SESSION_DAYS = 30

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const random = () => randomBytes(32).toString('base64url')
export const normaliseEmail = (value: string) => value.trim().toLowerCase()
export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 200

// ---------- not too often ----------
const attempts = new Map<string, number[]>()

// true: allowed (and counted); false: more than max within the window
export function allow (key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const recent = (attempts.get(key) ?? []).filter(t => t > now - windowMs)
  if (recent.length >= max) {
    attempts.set(key, recent)
    return false
  }
  attempts.set(key, [...recent, now])
  if (attempts.size > 10000) for (const [k, times] of attempts) if (!times.some(t => t > now - windowMs)) attempts.delete(k)
  return true
}

// ---------- link by e-mail ----------

// Makes a link for the account with this address and sends it. Returns the link (for the caller that may show it).
// An address nobody has gets no link and no error: the answer does not tell which addresses are known.
export async function sendLoginLink (email: string, reason: 'login' | 'invitation' = 'login'): Promise<string | null> {
  const [account] = await query<{ id: string, name: string }>('SELECT id, "name" FROM "Account" WHERE "email" = $1', [normaliseEmail(email)])
  if (!account) return null
  const token = random()
  await query('INSERT INTO "LoginToken" ("tokenHash", "accountId", "expiresAt") VALUES ($1, $2, now() + $3 * interval \'1 minute\')', [hash(token), account.id, TOKEN_MINUTES])
  // in the part after #: it is not sent to a server when the link is opened and stays out of logs
  const link = `${config.publicUrl}/login#token=${token}`
  const text = reason === 'invitation'
    ? `Guten Tag${account.name ? ' ' + account.name : ''}\n\nSie wurden als Kontakt Ihres Vereins im ${config.portalName} eingetragen. Mit diesem Link melden Sie sich an (${TOKEN_MINUTES} Minuten gültig, einmal verwendbar):\n\n${link}\n\nSpäter melden Sie sich unter ${config.publicUrl} mit Ihrer E-Mail-Adresse an und erhalten einen neuen Link.`
    : `Guten Tag${account.name ? ' ' + account.name : ''}\n\nMit diesem Link melden Sie sich im ${config.portalName} an (${TOKEN_MINUTES} Minuten gültig, einmal verwendbar):\n\n${link}\n\nHaben Sie den Link nicht angefordert, können Sie diese Nachricht ignorieren.`
  await sendMail(normaliseEmail(email), `${config.portalName}: Anmeldung`, text)
  return link
}

// Turns the token of a link into a session. null: the link is unknown, used or too old.
export async function openSession (token: string): Promise<string | null> {
  const [used] = await query<{ accountId: string }>(
    'UPDATE "LoginToken" SET "usedAt" = now() WHERE "tokenHash" = $1 AND "usedAt" IS NULL AND "expiresAt" > now() RETURNING "accountId"',
    [hash(String(token))]
  )
  if (!used) return null
  const session = random()
  await query('INSERT INTO "Session" ("idHash", "accountId", "expiresAt") VALUES ($1, $2, now() + $3 * interval \'1 day\')', [hash(session), used.accountId, SESSION_DAYS])
  await query('UPDATE "Account" SET "lastLoginAt" = now() WHERE id = $1', [used.accountId])
  await query('DELETE FROM "LoginToken" WHERE "expiresAt" < now() - interval \'1 day\'')
  await query('DELETE FROM "Session" WHERE "expiresAt" < now()')
  return session
}

export async function closeSession (session: string | undefined) {
  if (session) await query('DELETE FROM "Session" WHERE "idHash" = $1', [hash(session)])
}

export const sessionMaxAgeMs = SESSION_DAYS * 24 * 60 * 60 * 1000

// Who is behind a session cookie, with the clubs the account is a contact of. null: nobody.
export async function findViewer (session: string | undefined): Promise<Viewer | null> {
  if (!session) return null
  const [account] = await query<{ id: string, email: string, name: string, organiser: boolean }>(
    'SELECT a.id, a."email", a."name", a."organiser" FROM "Session" s JOIN "Account" a ON a.id = s."accountId" WHERE s."idHash" = $1 AND s."expiresAt" > now()',
    [hash(session)]
  )
  if (!account) return null
  const clubs = await query<{ clubId: string, role: ContactRole }>('SELECT "clubId", "role" FROM "ClubContact" WHERE "accountId" = $1', [account.id])
  return { accountId: account.id, email: account.email, name: account.name, organiser: account.organiser, clubs }
}
