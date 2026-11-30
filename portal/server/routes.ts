// The API of the portal. Every route says who may call it (see access.ts); a club that the caller may not see
// does not exist for the caller.
import Router from '@koa/router'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { Readable } from 'node:stream'
import type { Context } from 'koa'
import { checkEventDefinition, checkTeam, COUNTRY_CODES, doubleStarts, musicParts, REGISTRATION_FORMAT, REGISTRATION_FORMAT_VERSION } from '../../shared/registration.ts'
import type { EventDefinition, RegisteredClub, RegistrationFile } from '../../shared/registration.ts'
import { createZipWriter } from '../../shared/zip.ts'
import { canEditMusic, canEditRegistration, canSeeClub, canSeeEvent, canSetContact, today } from './access.ts'
import type { ContactRole, Viewer } from './access.ts'
import { allow, closeSession, isEmail, normaliseEmail, openSession, sendLoginLink, SESSION_COOKIE, sessionMaxAgeMs } from './auth.ts'
import { config, isHttps } from './config.ts'
import { query, tx } from './db.ts'
import type { Queryable } from './db.ts'
import { day, forbidden, HttpError, invalid, notFound, oneOf, readBody, readJson, requiredDay, requiredText, text, uuid } from './http.ts'

export const router = new Router({ prefix: '/api' })

const MINUTES = 60 * 1000
const MUSIC_TYPES = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.flac']

interface ClubRow { id: string, clubName: string, street: string | null, zipCode: string | null, city: string | null }
interface EventRow { id: string, eventName: string, eventDate: string, registrationDeadline: string, musicDeadline: string | null, definition: EventDefinition, published: boolean }
interface PersonRow { id: string, clubId: string, firstName: string, lastName: string, gender: 'f' | 'm' | 'x' | null, birthDate: string, nationality: string, licenceNumber: string | null, email: string | null }

// ---------- who is asking ----------

function viewerOf (ctx: Context): Viewer {
  const viewer = ctx.state.viewer as Viewer | undefined
  if (!viewer) throw new HttpError(401, 'Bitte anmelden.')
  return viewer
}

function organiserOf (ctx: Context): Viewer {
  const viewer = viewerOf(ctx)
  if (!viewer.organiser) throw forbidden()
  return viewer
}

// the club of the path, for a caller who may see it
async function clubOf (ctx: Context): Promise<{ viewer: Viewer, club: ClubRow }> {
  const viewer = viewerOf(ctx)
  const clubId = uuid(ctx.params.clubId)
  if (!canSeeClub(viewer, clubId)) throw notFound()
  const [club] = await query<ClubRow>('SELECT id, "clubName", "street", "zipCode", "city" FROM "Club" WHERE id = $1', [clubId])
  if (!club) throw notFound()
  return { viewer, club }
}

const EVENT_COLUMNS = 'id, "eventName", "eventDate", "registrationDeadline", "musicDeadline", "definition", "published"'

async function eventOf (ctx: Context, viewer: Viewer): Promise<EventRow> {
  const [event] = await query<EventRow>(`SELECT ${EVENT_COLUMNS} FROM "Event" WHERE id = $1`, [uuid(ctx.params.eventId)])
  if (!event || !canSeeEvent(viewer, event)) throw notFound()
  return event
}

// ---------- login ----------

router.get('/me', (ctx) => {
  ctx.body = { viewer: ctx.state.viewer ?? null, portalName: config.portalName }
})

// Asks for a login link. The answer is the same whether the address is known or not.
router.post('/login', async (ctx) => {
  const email = normaliseEmail(String((await readJson(ctx.req)).email ?? ''))
  if (!allow(`ip:${ctx.ip}`, 30, 15 * MINUTES) || !allow(`mail:${email}`, 5, 15 * MINUTES)) throw new HttpError(429, 'Zu viele Versuche. Bitte in einer Viertelstunde nochmals.')
  if (!isEmail(email)) throw invalid('Das ist keine E-Mail-Adresse.')
  if (config.showLoginLink) {
    ctx.body = { sent: true, link: await sendLoginLink(email) }
    return
  }
  // not waited for: how long the answer takes does not tell whether the address is known
  sendLoginLink(email).catch(error => console.error('login link could not be sent:', error instanceof Error ? error.message : error))
  ctx.body = { sent: true }
})

// The token of a link opens a session.
router.post('/login/token', async (ctx) => {
  if (!allow(`token:${ctx.ip}`, 30, 15 * MINUTES)) throw new HttpError(429, 'Zu viele Versuche. Bitte in einer Viertelstunde nochmals.')
  const session = await openSession(String((await readJson(ctx.req)).token ?? ''))
  if (!session) throw invalid('Der Link ist nicht mehr gültig. Bitte einen neuen anfordern.')
  ctx.cookies.set(SESSION_COOKIE, session, { httpOnly: true, sameSite: 'lax', secure: isHttps(), maxAge: sessionMaxAgeMs, overwrite: true })
  ctx.body = { ok: true }
})

router.post('/logout', async (ctx) => {
  await closeSession(ctx.cookies.get(SESSION_COOKIE))
  ctx.cookies.set(SESSION_COOKIE, null, { httpOnly: true, sameSite: 'lax', secure: isHttps(), overwrite: true })
  ctx.body = { ok: true }
})

// ---------- clubs and their contacts ----------

async function contactsOf (clubIds: string[]) {
  const rows = await query<{ clubId: string, role: ContactRole, name: string, email: string, lastLoginAt: string | null }>(
    'SELECT c."clubId", c."role", a."name", a."email", a."lastLoginAt" FROM "ClubContact" c JOIN "Account" a ON a.id = c."accountId" WHERE c."clubId" = ANY($1)',
    [clubIds]
  )
  return (clubId: string, role: ContactRole) => {
    const row = rows.find(r => r.clubId === clubId && r.role === role)
    return row ? { name: row.name, email: row.email, lastLoginAt: row.lastLoginAt } : null
  }
}

// the clubs the caller may see
router.get('/clubs', async (ctx) => {
  const viewer = viewerOf(ctx)
  const clubs = viewer.organiser
    ? await query<ClubRow>('SELECT id, "clubName", "street", "zipCode", "city" FROM "Club" ORDER BY "clubName"')
    : await query<ClubRow>('SELECT id, "clubName", "street", "zipCode", "city" FROM "Club" WHERE id = ANY($1) ORDER BY "clubName"', [viewer.clubs.map(c => c.clubId)])
  const contact = await contactsOf(clubs.map(c => c.id))
  ctx.body = clubs.map(club => ({ ...club, responsible: contact(club.id, 'responsible'), deputy: contact(club.id, 'deputy') }))
})

function clubValues (body: Record<string, unknown>) {
  return { street: text(body.street, 'Strasse'), zipCode: text(body.zipCode, 'PLZ', { max: 12 }), city: text(body.city, 'Ort') }
}

const uniqueViolation = (error: unknown) => (error as { code?: string })?.code === '23505'

router.post('/clubs', async (ctx) => {
  organiserOf(ctx)
  const body = await readJson(ctx.req)
  const { street, zipCode, city } = clubValues(body)
  try {
    const [club] = await query('INSERT INTO "Club" (id, "clubName", "street", "zipCode", "city") VALUES ($1, $2, $3, $4, $5) RETURNING id', [randomUUID(), requiredText(body.clubName, 'Name des Vereins'), street, zipCode, city])
    ctx.body = club
  } catch (error) {
    if (uniqueViolation(error)) throw new HttpError(409, 'Einen Verein mit diesem Namen gibt es schon.')
    throw error
  }
})

router.put('/clubs/:clubId', async (ctx) => {
  const { viewer, club } = await clubOf(ctx)
  const body = await readJson(ctx.req)
  const { street, zipCode, city } = clubValues(body)
  // the name is what the organiser knows the club by
  const clubName = viewer.organiser ? requiredText(body.clubName, 'Name des Vereins') : club.clubName
  try {
    await query('UPDATE "Club" SET "clubName" = $2, "street" = $3, "zipCode" = $4, "city" = $5, "updatedAt" = now() WHERE id = $1', [club.id, clubName, street, zipCode, city])
  } catch (error) {
    if (uniqueViolation(error)) throw new HttpError(409, 'Einen Verein mit diesem Namen gibt es schon.')
    throw error
  }
  ctx.body = { ok: true }
})

// Names the responsible person or the deputy of a club. ?invite=true sends the person a login link.
router.put('/clubs/:clubId/contacts/:role', async (ctx) => {
  const { viewer, club } = await clubOf(ctx)
  const role = oneOf(ctx.params.role, ['responsible', 'deputy'] as const, 'Rolle', { required: true }) as ContactRole
  if (!canSetContact(viewer, club.id, role)) throw forbidden()
  const body = await readJson(ctx.req)
  const name = requiredText(body.name, 'Name')
  const email = normaliseEmail(requiredText(body.email, 'E-Mail'))
  if (!isEmail(email)) throw invalid('Das ist keine E-Mail-Adresse.')
  await tx(async (q) => {
    // the name of an account that exists is only changed by the organiser: an address may belong to somebody else
    const [account] = await query<{ id: string }>(
      `INSERT INTO "Account" (id, "email", "name") VALUES ($1, $2, $3)
       ON CONFLICT ("email") DO UPDATE SET "name" = CASE WHEN $4 OR "Account"."name" = '' THEN EXCLUDED."name" ELSE "Account"."name" END
       RETURNING id`,
      [randomUUID(), email, name, viewer.organiser], q
    )
    await query(
      'INSERT INTO "ClubContact" ("clubId", "role", "accountId") VALUES ($1, $2, $3) ON CONFLICT ("clubId", "role") DO UPDATE SET "accountId" = EXCLUDED."accountId"',
      [club.id, role, account.id], q
    )
  })
  let link: string | null = null
  if (ctx.query.invite === 'true') {
    if (!allow(`invite:${viewer.accountId}`, 60, 15 * MINUTES)) throw new HttpError(429, 'Zu viele Einladungen. Bitte in einer Viertelstunde nochmals.')
    link = await sendLoginLink(email, 'invitation')
  }
  ctx.body = { ok: true, link: config.showLoginLink ? link : undefined }
})

router.delete('/clubs/:clubId/contacts/:role', async (ctx) => {
  const { viewer, club } = await clubOf(ctx)
  const role = oneOf(ctx.params.role, ['responsible', 'deputy'] as const, 'Rolle', { required: true }) as ContactRole
  if (!canSetContact(viewer, club.id, role)) throw forbidden()
  await query('DELETE FROM "ClubContact" WHERE "clubId" = $1 AND "role" = $2', [club.id, role])
  ctx.body = { ok: true }
})

// ---------- persons of a club ----------

const PERSON_COLUMNS = 'id, "clubId", "firstName", "lastName", "gender", "birthDate", "nationality", "licenceNumber", "email"'

function personValues (body: Record<string, unknown>) {
  const birthDate = requiredDay(body.birthDate, 'Geburtsdatum')
  if (birthDate > today() || birthDate < '1900-01-01') throw invalid('Das Geburtsdatum liegt nicht zwischen 1900 und heute.')
  const nationality = requiredText(body.nationality, 'Nationalität', 2).toUpperCase()
  if (!COUNTRY_CODES.includes(nationality)) throw invalid('Die Nationalität ist kein Ländercode (z. B. CH).')
  const email = text(body.email, 'E-Mail')
  if (email && !isEmail(email)) throw invalid('Das ist keine E-Mail-Adresse.')
  return [
    requiredText(body.firstName, 'Vorname', 100), requiredText(body.lastName, 'Name', 100), oneOf(body.gender, ['f', 'm', 'x'] as const, 'Geschlecht'),
    birthDate, nationality, text(body.licenceNumber, 'Lizenz-Nr.', { max: 40 }), email ? normaliseEmail(email) : null
  ]
}

// A competition whose registration is closed and that has not taken place yet, in which the person is registered.
// The club does not change such a person any more: the classes of the teams depend on it.
async function closedRegistrationOf (personId: string): Promise<string | null> {
  const [row] = await query<{ eventName: string }>(
    `SELECT e."eventName" FROM "Event" e
     WHERE e."registrationDeadline" < $2 AND e."eventDate" >= $2 AND (
       EXISTS (SELECT 1 FROM "Team" t JOIN "TeamMember" m ON m."teamId" = t.id WHERE t."eventId" = e.id AND m."personId" = $1)
       OR EXISTS (SELECT 1 FROM "JudgeEntry" j WHERE j."eventId" = e.id AND j."personId" = $1))
     LIMIT 1`,
    [personId, today()]
  )
  return row?.eventName ?? null
}

router.get('/clubs/:clubId/persons', async (ctx) => {
  const { club } = await clubOf(ctx)
  ctx.body = await query<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM "Person" WHERE "clubId" = $1 ORDER BY "lastName", "firstName"`, [club.id])
})

router.post('/clubs/:clubId/persons', async (ctx) => {
  const { club } = await clubOf(ctx)
  const values = personValues(await readJson(ctx.req))
  const [person] = await query(
    `INSERT INTO "Person" (id, "clubId", "firstName", "lastName", "gender", "birthDate", "nationality", "licenceNumber", "email")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${PERSON_COLUMNS}`,
    [randomUUID(), club.id, ...values]
  )
  ctx.body = person
})

async function personOf (ctx: Context, clubId: string): Promise<PersonRow> {
  const [person] = await query<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM "Person" WHERE id = $1 AND "clubId" = $2`, [uuid(ctx.params.personId), clubId])
  if (!person) throw notFound()
  return person
}

router.put('/clubs/:clubId/persons/:personId', async (ctx) => {
  const { viewer, club } = await clubOf(ctx)
  const person = await personOf(ctx, club.id)
  const values = personValues(await readJson(ctx.req))
  const closed = viewer.organiser ? null : await closedRegistrationOf(person.id)
  if (closed) throw new HttpError(409, `Die Person ist für «${closed}» gemeldet und der Meldeschluss ist vorbei. Änderungen bitte dem Veranstalter melden.`)
  const [updated] = await query(
    `UPDATE "Person" SET "firstName" = $3, "lastName" = $4, "gender" = $5, "birthDate" = $6, "nationality" = $7, "licenceNumber" = $8, "email" = $9, "updatedAt" = now()
     WHERE id = $1 AND "clubId" = $2 RETURNING ${PERSON_COLUMNS}`,
    [person.id, club.id, ...values]
  )
  ctx.body = updated
})

router.delete('/clubs/:clubId/persons/:personId', async (ctx) => {
  const { club } = await clubOf(ctx)
  const person = await personOf(ctx, club.id)
  const [used] = await query(
    'SELECT 1 FROM "TeamMember" WHERE "personId" = $1 UNION ALL SELECT 1 FROM "JudgeEntry" WHERE "personId" = $1 LIMIT 1',
    [person.id]
  )
  if (used) throw new HttpError(409, 'Die Person ist in einem Team oder als Wertungsrichter:in gemeldet. Bitte zuerst dort entfernen.')
  await query('DELETE FROM "Person" WHERE id = $1 AND "clubId" = $2', [person.id, club.id])
  ctx.body = { ok: true }
})

// ---------- competitions ----------

router.get('/events', async (ctx) => {
  const viewer = viewerOf(ctx)
  ctx.body = await query<EventRow>(`SELECT ${EVENT_COLUMNS} FROM "Event" ${viewer.organiser ? '' : 'WHERE "published"'} ORDER BY "eventDate" DESC`)
})

function eventValues (body: Record<string, unknown>) {
  const eventDate = requiredDay(body.eventDate, 'Datum des Wettkampfs')
  const registrationDeadline = requiredDay(body.registrationDeadline, 'Meldeschluss')
  const musicDeadline = day(body.musicDeadline, 'Frist für die Musik')
  if (registrationDeadline > eventDate) throw invalid('Der Meldeschluss liegt nach dem Wettkampf.')
  if (musicDeadline && musicDeadline > eventDate) throw invalid('Die Frist für die Musik liegt nach dem Wettkampf.')
  const problems = checkEventDefinition(body.definition)
  if (problems.length) throw invalid(`Die Ausschreibung stimmt nicht: ${problems.join('; ')}`)
  const d = body.definition as EventDefinition
  // only what the format knows is stored
  const definition: EventDefinition = {
    ageClasses: d.ageClasses.map(c => ({ name: c.name.trim(), maxAge: c.maxAge })),
    disciplines: d.disciplines.map(x => ({ key: x.key, name: x.name.trim(), minMembers: x.minMembers, maxMembers: x.maxMembers, ageClasses: x.ageClasses, parts: x.parts.map(part => ({ key: part.key, name: part.name.trim(), music: part.music })) })),
    judgeSkills: d.judgeSkills.map(s => s.trim())
  }
  return { eventName: requiredText(body.eventName, 'Name des Wettkampfs'), eventDate, registrationDeadline, musicDeadline, definition, published: body.published === true }
}

router.post('/events', async (ctx) => {
  organiserOf(ctx)
  const v = eventValues(await readJson(ctx.req))
  try {
    const [event] = await query(
      'INSERT INTO "Event" (id, "eventName", "eventDate", "registrationDeadline", "musicDeadline", "definition", "published") VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
      [randomUUID(), v.eventName, v.eventDate, v.registrationDeadline, v.musicDeadline, JSON.stringify(v.definition), v.published]
    )
    ctx.body = event
  } catch (error) {
    if (uniqueViolation(error)) throw new HttpError(409, 'Einen Wettkampf mit diesem Namen gibt es schon.')
    throw error
  }
})

router.put('/events/:eventId', async (ctx) => {
  const viewer = organiserOf(ctx)
  const event = await eventOf(ctx, viewer)
  const v = eventValues(await readJson(ctx.req))
  // what is registered already has to fit the new definition
  const used = await query<{ discipline: string, ageClass: string | null }>('SELECT DISTINCT "discipline", "ageClass" FROM "Team" WHERE "eventId" = $1', [event.id])
  for (const team of used) {
    const discipline = v.definition.disciplines.find(d => d.key === team.discipline)
    if (!discipline) throw new HttpError(409, `Für die Disziplin «${team.discipline}» sind Teams gemeldet: sie kann nicht entfernt werden.`)
    if (team.ageClass && discipline.ageClasses && !v.definition.ageClasses.some(c => c.name === team.ageClass)) throw new HttpError(409, `In der Altersklasse «${team.ageClass}» sind Teams gemeldet: sie kann nicht entfernt werden.`)
  }
  const withMusic = await query<{ discipline: string, part: string }>('SELECT DISTINCT t."discipline", m."part" FROM "Music" m JOIN "Team" t ON t.id = m."teamId" WHERE t."eventId" = $1', [event.id])
  for (const music of withMusic) {
    if (!musicParts(v.definition.disciplines.find(d => d.key === music.discipline)).some(part => part.key === music.part)) throw new HttpError(409, `Für «${music.part}» (${music.discipline}) ist Musik hochgeladen: der Teil kann nicht entfernt werden.`)
  }
  try {
    await query(
      'UPDATE "Event" SET "eventName" = $2, "eventDate" = $3, "registrationDeadline" = $4, "musicDeadline" = $5, "definition" = $6, "published" = $7, "updatedAt" = now() WHERE id = $1',
      [event.id, v.eventName, v.eventDate, v.registrationDeadline, v.musicDeadline, JSON.stringify(v.definition), v.published]
    )
  } catch (error) {
    if (uniqueViolation(error)) throw new HttpError(409, 'Einen Wettkampf mit diesem Namen gibt es schon.')
    throw error
  }
  ctx.body = { ok: true }
})

// ---------- the registration of a club for a competition ----------

interface TeamRow { id: string, clubId: string, discipline: string, teamName: string, ageClass: string | null }

async function loadRegistration (event: EventRow, clubId: string) {
  const persons = await query<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM "Person" WHERE "clubId" = $1 ORDER BY "lastName", "firstName"`, [clubId])
  const teams = await query<TeamRow>('SELECT id, "clubId", "discipline", "teamName", "ageClass" FROM "Team" WHERE "eventId" = $1 AND "clubId" = $2 ORDER BY "discipline", "teamName"', [event.id, clubId])
  const members = await query<{ teamId: string, personId: string }>('SELECT "teamId", "personId" FROM "TeamMember" WHERE "teamId" = ANY($1) ORDER BY "position"', [teams.map(t => t.id)])
  const music = await query<{ teamId: string, part: string, fileName: string, storedName: string, bytes: number, uploadedAt: string }>('SELECT "teamId", "part", "fileName", "storedName", "bytes", "uploadedAt" FROM "Music" WHERE "teamId" = ANY($1)', [teams.map(t => t.id)])
  const judges = await query<{ personId: string, skills: string[], availability: 'half' | 'full' | null, remark: string | null }>('SELECT "personId", "skills", "availability", "remark" FROM "JudgeEntry" WHERE "eventId" = $1 AND "clubId" = $2', [event.id, clubId])
  const [submission] = await query<{ submittedAt: string }>('SELECT "submittedAt" FROM "Submission" WHERE "eventId" = $1 AND "clubId" = $2', [event.id, clubId])
  const birthDate = new Map(persons.map(p => [p.id, p.birthDate]))
  const withMembers = teams.map((team) => {
    const memberIds = members.filter(m => m.teamId === team.id).map(m => m.personId)
    const toCheck = { teamName: team.teamName, discipline: team.discipline, ageClass: team.ageClass, members: memberIds.map(id => ({ id, birthDate: birthDate.get(id) ?? '' })) }
    // what the team has uploaded, for the parts of its discipline that bring music
    const wanted = musicParts(event.definition.disciplines.find(d => d.key === team.discipline)).map(part => part.key)
    const files = music.filter(m => m.teamId === team.id && wanted.includes(m.part))
    return { id: team.id, discipline: team.discipline, teamName: team.teamName, ageClass: team.ageClass, memberIds, music: files.map(f => ({ part: f.part, fileName: f.fileName, bytes: f.bytes, uploadedAt: f.uploadedAt })), musicWanted: wanted.length, problems: checkTeam(event.definition, event.eventDate, toCheck), toCheck, files }
  })
  return { persons, teams: withMembers, judges, submittedAt: submission?.submittedAt ?? null, doubleStarts: doubleStarts(withMembers.map(t => t.toCheck)) }
}

router.get('/clubs/:clubId/events/:eventId/registration', async (ctx) => {
  const { viewer, club } = await clubOf(ctx)
  const event = await eventOf(ctx, viewer)
  const registration = await loadRegistration(event, club.id)
  ctx.body = {
    event,
    club,
    persons: registration.persons,
    teams: registration.teams.map(({ toCheck, files, ...team }) => team),
    judges: registration.judges,
    doubleStarts: registration.doubleStarts,
    submittedAt: registration.submittedAt,
    editable: canEditRegistration(viewer, club.id, event, today()),
    musicEditable: canEditMusic(viewer, club.id, event, today())
  }
})

async function editableRegistration (ctx: Context) {
  const { viewer, club } = await clubOf(ctx)
  const event = await eventOf(ctx, viewer)
  if (!canEditRegistration(viewer, club.id, event, today())) throw new HttpError(409, 'Der Meldeschluss ist vorbei. Änderungen bitte dem Veranstalter melden.')
  return { viewer, club, event }
}

// what a club changes after it submitted is not submitted any more; the organiser corrects without that
async function changed (q: Queryable, viewer: Viewer, eventId: string, clubId: string) {
  if (!viewer.organiser) await query('DELETE FROM "Submission" WHERE "eventId" = $1 AND "clubId" = $2', [eventId, clubId], q)
}

async function teamValues (body: Record<string, unknown>, event: EventRow, clubId: string) {
  const disciplineKey = requiredText(body.discipline, 'Disziplin', 60)
  const discipline = event.definition.disciplines.find(d => d.key === disciplineKey)
  if (!discipline) throw invalid('Diese Disziplin gibt es an diesem Wettkampf nicht.')
  const ageClass = discipline.ageClasses ? oneOf(body.ageClass, event.definition.ageClasses.map(c => c.name), 'Altersklasse') : null
  if (!Array.isArray(body.memberIds) || body.memberIds.length > 100) throw invalid('Die Mitglieder des Teams fehlen.')
  const memberIds = [...new Set(body.memberIds.map(id => uuid(id)))]
  // only persons of this club
  const own = await query<{ id: string }>('SELECT id FROM "Person" WHERE "clubId" = $1 AND id = ANY($2)', [clubId, memberIds])
  if (own.length !== memberIds.length) throw invalid('Ein Mitglied gehört nicht zu diesem Verein.')
  return { discipline: discipline.key, teamName: requiredText(body.teamName, 'Name des Teams', 100), ageClass, memberIds }
}

async function saveTeam (q: Queryable, teamId: string, memberIds: string[]) {
  await query('DELETE FROM "TeamMember" WHERE "teamId" = $1', [teamId], q)
  for (const [position, personId] of memberIds.entries()) {
    await query('INSERT INTO "TeamMember" ("teamId", "personId", "position") VALUES ($1, $2, $3)', [teamId, personId, position], q)
  }
}

const teamNameTaken = () => new HttpError(409, 'In dieser Disziplin gibt es schon ein Team mit diesem Namen.')

router.post('/clubs/:clubId/events/:eventId/teams', async (ctx) => {
  const { viewer, club, event } = await editableRegistration(ctx)
  const v = await teamValues(await readJson(ctx.req), event, club.id)
  const id = randomUUID()
  try {
    await tx(async (q) => {
      await query('INSERT INTO "Team" (id, "eventId", "clubId", "discipline", "teamName", "ageClass") VALUES ($1, $2, $3, $4, $5, $6)', [id, event.id, club.id, v.discipline, v.teamName, v.ageClass], q)
      await saveTeam(q, id, v.memberIds)
      await changed(q, viewer, event.id, club.id)
    })
  } catch (error) {
    if (uniqueViolation(error)) throw teamNameTaken()
    throw error
  }
  ctx.body = { id }
})

async function teamOf (ctx: Context, eventId: string, clubId: string): Promise<TeamRow> {
  const [team] = await query<TeamRow>('SELECT id, "clubId", "discipline", "teamName", "ageClass" FROM "Team" WHERE id = $1 AND "eventId" = $2 AND "clubId" = $3', [uuid(ctx.params.teamId), eventId, clubId])
  if (!team) throw notFound()
  return team
}

router.put('/clubs/:clubId/events/:eventId/teams/:teamId', async (ctx) => {
  const { viewer, club, event } = await editableRegistration(ctx)
  const team = await teamOf(ctx, event.id, club.id)
  const v = await teamValues(await readJson(ctx.req), event, club.id)
  try {
    await tx(async (q) => {
      await query('UPDATE "Team" SET "discipline" = $2, "teamName" = $3, "ageClass" = $4, "updatedAt" = now() WHERE id = $1', [team.id, v.discipline, v.teamName, v.ageClass], q)
      await saveTeam(q, team.id, v.memberIds)
      await changed(q, viewer, event.id, club.id)
    })
  } catch (error) {
    if (uniqueViolation(error)) throw teamNameTaken()
    throw error
  }
  ctx.body = { ok: true }
})

const musicPath = (storedName: string) => join(config.filesDir, 'music', storedName)

// removes the music of a team: of one part, or all of it
async function removeMusicFiles (teamId: string, part?: string) {
  const removed = part === undefined
    ? await query<{ storedName: string }>('DELETE FROM "Music" WHERE "teamId" = $1 RETURNING "storedName"', [teamId])
    : await query<{ storedName: string }>('DELETE FROM "Music" WHERE "teamId" = $1 AND "part" = $2 RETURNING "storedName"', [teamId, part])
  for (const old of removed) await unlink(musicPath(old.storedName)).catch(() => undefined)
}

router.delete('/clubs/:clubId/events/:eventId/teams/:teamId', async (ctx) => {
  const { viewer, club, event } = await editableRegistration(ctx)
  const team = await teamOf(ctx, event.id, club.id)
  await removeMusicFiles(team.id)
  await tx(async (q) => {
    await query('DELETE FROM "Team" WHERE id = $1', [team.id], q)
    await changed(q, viewer, event.id, club.id)
  })
  ctx.body = { ok: true }
})

// ---------- judges ----------

router.put('/clubs/:clubId/events/:eventId/judges/:personId', async (ctx) => {
  const { viewer, club, event } = await editableRegistration(ctx)
  const person = await personOf(ctx, club.id)
  const body = await readJson(ctx.req)
  if (!Array.isArray(body.skills)) throw invalid('Die Einsätze fehlen.')
  const skills = event.definition.judgeSkills.filter(skill => (body.skills as unknown[]).includes(skill))
  if (skills.length !== new Set(body.skills).size) throw invalid('Einen der Einsätze gibt es an diesem Wettkampf nicht.')
  const availability = oneOf(body.availability, ['half', 'full'] as const, 'Einsatzdauer')
  const remark = text(body.remark, 'Bemerkung', { max: 500 })
  await tx(async (q) => {
    await query(
      `INSERT INTO "JudgeEntry" ("eventId", "personId", "clubId", "skills", "availability", "remark") VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT ("eventId", "personId") DO UPDATE SET "skills" = EXCLUDED."skills", "availability" = EXCLUDED."availability", "remark" = EXCLUDED."remark"`,
      [event.id, person.id, club.id, JSON.stringify(skills), availability, remark], q
    )
    await changed(q, viewer, event.id, club.id)
  })
  ctx.body = { ok: true }
})

router.delete('/clubs/:clubId/events/:eventId/judges/:personId', async (ctx) => {
  const { viewer, club, event } = await editableRegistration(ctx)
  const person = await personOf(ctx, club.id)
  await tx(async (q) => {
    await query('DELETE FROM "JudgeEntry" WHERE "eventId" = $1 AND "personId" = $2 AND "clubId" = $3', [event.id, person.id, club.id], q)
    await changed(q, viewer, event.id, club.id)
  })
  ctx.body = { ok: true }
})

// ---------- music of a team ----------

async function musicTeam (ctx: Context, change: boolean) {
  const { viewer, club } = await clubOf(ctx)
  const event = await eventOf(ctx, viewer)
  const team = await teamOf(ctx, event.id, club.id)
  if (change && !canEditMusic(viewer, club.id, event, today())) throw new HttpError(409, 'Die Frist für die Musik ist vorbei. Bitte beim Veranstalter melden.')
  // the part of the discipline the music is for
  const part = musicParts(event.definition.disciplines.find(d => d.key === team.discipline)).find(p => p.key === ctx.params.part)
  if (!part) throw invalid('Für diesen Teil braucht es keine Musik.')
  return { viewer, club, event, team, part }
}

// The body is the file, its name is in ?name=. It replaces the music the team had for this part.
router.put('/clubs/:clubId/events/:eventId/teams/:teamId/music/:part', async (ctx) => {
  const { viewer, team, part } = await musicTeam(ctx, true)
  // the name as the club gave it, without folders and control characters
  const fileName = String(ctx.query.name ?? '').split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 150) ?? ''
  const type = extname(fileName).toLowerCase()
  if (!fileName || !MUSIC_TYPES.includes(type)) throw invalid(`Die Musik ist eine Datei vom Typ ${MUSIC_TYPES.map(t => t.slice(1)).join(', ')}.`)
  const data = await readBody(ctx.req, config.maxMusicBytes)
  if (!data.length) throw invalid('Die Datei ist leer.')
  const storedName = `${randomUUID()}${type}`
  await mkdir(join(config.filesDir, 'music'), { recursive: true })
  await writeFile(musicPath(storedName), data)
  await removeMusicFiles(team.id, part.key)
  await query('INSERT INTO "Music" ("teamId", "part", "fileName", "storedName", "bytes", "uploadedBy") VALUES ($1, $2, $3, $4, $5, $6)', [team.id, part.key, fileName, storedName, data.length, viewer.accountId])
  ctx.body = { fileName, bytes: data.length }
})

router.get('/clubs/:clubId/events/:eventId/teams/:teamId/music/:part', async (ctx) => {
  const { team, part } = await musicTeam(ctx, false)
  const [music] = await query<{ fileName: string, storedName: string }>('SELECT "fileName", "storedName" FROM "Music" WHERE "teamId" = $1 AND "part" = $2', [team.id, part.key])
  if (!music) throw notFound()
  ctx.set('Content-Type', 'application/octet-stream')
  ctx.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(music.fileName)}`)
  ctx.body = await readFile(musicPath(music.storedName))
})

router.delete('/clubs/:clubId/events/:eventId/teams/:teamId/music/:part', async (ctx) => {
  const { team, part } = await musicTeam(ctx, true)
  await removeMusicFiles(team.id, part.key)
  ctx.body = { ok: true }
})

// ---------- submitting ----------

// The club says: this is our registration. Only one without open problems can be submitted.
router.post('/clubs/:clubId/events/:eventId/submit', async (ctx) => {
  const { viewer, club, event } = await editableRegistration(ctx)
  const registration = await loadRegistration(event, club.id)
  if (!registration.teams.length && !registration.judges.length) throw invalid('Die Anmeldung ist leer.')
  if (registration.teams.some(t => t.problems.length) || registration.doubleStarts.length) throw invalid('Die Anmeldung hat noch offene Punkte. Bitte zuerst beheben.')
  await query(
    'INSERT INTO "Submission" ("eventId", "clubId", "submittedBy") VALUES ($1, $2, $3) ON CONFLICT ("eventId", "clubId") DO UPDATE SET "submittedAt" = now(), "submittedBy" = EXCLUDED."submittedBy"',
    [event.id, club.id, viewer.accountId]
  )
  ctx.body = { ok: true }
})

router.delete('/clubs/:clubId/events/:eventId/submit', async (ctx) => {
  const { club, event } = await editableRegistration(ctx)
  await query('DELETE FROM "Submission" WHERE "eventId" = $1 AND "clubId" = $2', [event.id, club.id])
  ctx.body = { ok: true }
})

// ---------- the organiser: all registrations of a competition ----------

async function registeredClubs (event: EventRow) {
  const clubs = await query<ClubRow>(
    `SELECT id, "clubName", "street", "zipCode", "city" FROM "Club" c
     WHERE EXISTS (SELECT 1 FROM "Team" t WHERE t."eventId" = $1 AND t."clubId" = c.id) OR EXISTS (SELECT 1 FROM "JudgeEntry" j WHERE j."eventId" = $1 AND j."clubId" = c.id)
     ORDER BY "clubName"`,
    [event.id]
  )
  const contact = await contactsOf(clubs.map(c => c.id))
  return await Promise.all(clubs.map(async club => ({ club, responsible: contact(club.id, 'responsible'), deputy: contact(club.id, 'deputy'), registration: await loadRegistration(event, club.id) })))
}

// one row per club, as the organiser kept it in a spreadsheet: participants, teams per discipline, judges, music
router.get('/events/:eventId/overview', async (ctx) => {
  const viewer = organiserOf(ctx)
  const event = await eventOf(ctx, viewer)
  const rows = (await registeredClubs(event)).map(({ club, responsible, registration }) => {
    return {
      clubId: club.id,
      clubName: club.clubName,
      responsible: responsible ? { name: responsible.name, email: responsible.email } : null,
      participants: new Set(registration.teams.flatMap(t => t.memberIds)).size,
      teams: Object.fromEntries(event.definition.disciplines.map(d => [d.key, registration.teams.filter(t => t.discipline === d.key).length])),
      judges: registration.judges.length,
      // pieces of music: one per team and part that brings music
      musicNeeded: registration.teams.reduce((sum, t) => sum + t.musicWanted, 0),
      musicUploaded: registration.teams.reduce((sum, t) => sum + t.music.length, 0),
      problems: registration.teams.reduce((sum, t) => sum + t.problems.length, 0) + registration.doubleStarts.length,
      submittedAt: registration.submittedAt
    }
  })
  ctx.body = { event, rows }
})

// a file name that works on every computer, keeping what it says
const safeFileName = (name: string) => name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file'

// The registrations of a competition (shared/registration.ts) and where the music of each team is stored.
async function registrationFile (event: EventRow) {
  const music: { name: string, storedName: string }[] = []
  const used = new Set<string>()
  const clubs: RegisteredClub[] = (await registeredClubs(event)).map(({ club, responsible, deputy, registration }) => {
    const inTeams = new Set(registration.teams.flatMap(t => t.memberIds))
    const needed = new Set([...inTeams, ...registration.judges.map(j => j.personId)])
    return {
      clubName: club.clubName,
      street: club.street,
      zipCode: club.zipCode,
      city: club.city,
      responsible: responsible ? { name: responsible.name, email: responsible.email } : null,
      deputy: deputy ? { name: deputy.name, email: deputy.email } : null,
      submittedAt: registration.submittedAt,
      // only the persons that are registered, and of them only what the competition needs
      persons: registration.persons.filter(p => needed.has(p.id)).map(p => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, gender: p.gender, birthDate: p.birthDate, nationality: p.nationality, licenceNumber: p.licenceNumber })),
      teams: registration.teams.map((t) => {
        const files: { [part: string]: string } = {}
        for (const file of t.files) {
          // club, team and part tell whose music it is; a number keeps two files of the same name apart
          const base = safeFileName(`${club.clubName} - ${t.teamName} - ${file.part}`)
          let name = `${base}${extname(file.fileName).toLowerCase()}`
          for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})${extname(file.fileName).toLowerCase()}`
          used.add(name.toLowerCase())
          files[file.part] = name
          music.push({ name, storedName: file.storedName })
        }
        return { id: t.id, teamName: t.teamName, discipline: t.discipline, ageClass: t.ageClass, memberIds: t.memberIds, music: files }
      }),
      judges: registration.judges.map(j => ({ personId: j.personId, skills: j.skills, availability: j.availability, participant: inTeams.has(j.personId), remark: j.remark }))
    }
  })
  const file: RegistrationFile = {
    format: REGISTRATION_FORMAT,
    formatVersion: REGISTRATION_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    event: { eventName: event.eventName, eventDate: event.eventDate, definition: event.definition },
    clubs
  }
  return { file, music }
}

// The registrations of a competition as one file: what the scoring system reads (without the music).
router.get('/events/:eventId/registration.json', async (ctx) => {
  const viewer = organiserOf(ctx)
  const event = await eventOf(ctx, viewer)
  ctx.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${safeFileName(event.eventName)}.registration.json`)}`)
  ctx.body = (await registrationFile(event)).file
})

// The registrations with the music of the teams as one zip file: registration.json and music/<file>.
// It is written file by file, so the music of a whole competition never has to fit into memory at once.
router.get('/events/:eventId/registration.zip', async (ctx) => {
  const viewer = organiserOf(ctx)
  const event = await eventOf(ctx, viewer)
  const { file, music } = await registrationFile(event)
  const zip = createZipWriter()
  ctx.set('Content-Type', 'application/zip')
  ctx.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${safeFileName(event.eventName)}.registration.zip`)}`)
  ctx.body = Readable.from((async function * () {
    yield zip.add('registration.json', JSON.stringify(file, null, 2))
    for (const piece of music) yield zip.add(`music/${piece.name}`, await readFile(musicPath(piece.storedName)))
    yield zip.end()
  })())
})
