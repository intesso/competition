// The API against a real database: who gets in, and that a club sees and changes nothing of another club.
// Needs PORTAL_TEST_DATABASE_URL (a database that may be emptied); without it these tests are skipped.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { readZip } from '../../shared/zip.ts'

const databaseUrl = process.env.PORTAL_TEST_DATABASE_URL
const skip = databaseUrl ? false : 'PORTAL_TEST_DATABASE_URL is not set'
const filesDir = mkdtempSync(join(tmpdir(), 'portal-test-'))

let base = ''
let server: Server
let end: () => Promise<void> = async () => undefined

// a browser: keeps the cookie of the session
function client () {
  let cookie = ''
  async function call (method: string, path: string, body?: unknown, options: { header?: boolean, raw?: Buffer } = {}) {
    const headers: Record<string, string> = {}
    if (cookie) headers.Cookie = cookie
    if (options.header !== false && method !== 'GET') headers['X-Portal'] = '1'
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await fetch(base + path, { method, headers, body: options.raw ? new Uint8Array(options.raw) : (body === undefined ? undefined : JSON.stringify(body)) })
    const set = response.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    const type = response.headers.get('content-type') ?? ''
    return { status: response.status, body: type.includes('json') ? await response.json() as any : Buffer.from(await response.arrayBuffer()), headers: response.headers }
  }
  async function login (email: string) {
    const asked = await call('POST', '/api/login', { email })
    assert.equal(asked.status, 200)
    if (!asked.body.link) return false
    const opened = await call('POST', '/api/login/token', { token: asked.body.link.split('#token=')[1] })
    return opened.status === 200
  }
  return { call, login, get: (path: string) => call('GET', path), post: (path: string, body?: unknown) => call('POST', path, body ?? {}), put: (path: string, body?: unknown) => call('PUT', path, body ?? {}), del: (path: string) => call('DELETE', path) }
}

const definition = {
  ageClasses: [{ name: 'u12', maxAge: 11 }, { name: 'u15', maxAge: 14 }, { name: 'open', maxAge: null }],
  disciplines: [
    { key: 'show', name: 'Show', minMembers: 2, maxMembers: 4, ageClasses: true, parts: [{ key: 'speed', name: 'Speed', music: false }, { key: 'show', name: 'Show', music: true }] },
    { key: 'relay', name: 'Relay', minMembers: 2, maxMembers: 2, ageClasses: true, parts: [{ key: 'relay', name: 'Relay', music: false }] }
  ],
  judgeSkills: ['Speed', 'Show']
}
const person = (firstName: string, birthDate: string) => ({ firstName, lastName: 'Example', gender: 'f', birthDate, nationality: 'CH', licenceNumber: '', email: '' })

const organiser = client()
const anna = client() // responsible of club A
const ben = client() // responsible of club B
let clubA = ''; let clubB = ''; let eventId = ''
const people: Record<string, string> = {}
let teamId = ''

before(async () => {
  if (skip) return
  process.env.DATABASE_URL = databaseUrl
  process.env.PORTAL_ORGANISERS = 'organiser@example.org'
  process.env.DEV_SHOW_LOGIN_LINK = 'true'
  process.env.FILES_DIR = filesDir
  process.env.PUBLIC_URL = 'http://localhost'
  const { pool, setupDatabase } = await import('./db.ts')
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await setupDatabase()
  const { createApp } = await import('./app.ts')
  server = createApp().listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  end = async () => { await pool.end() }
})

after(async () => {
  server?.close()
  await end()
  rmSync(filesDir, { recursive: true, force: true })
})

test('an address nobody has gets the same answer and no link', { skip }, async () => {
  const nobody = client()
  const asked = await nobody.post('/api/login', { email: 'nobody@example.org' })
  assert.deepEqual([asked.status, asked.body.sent, asked.body.link], [200, true, null])
  assert.equal((await nobody.post('/api/login', { email: 'not an address' })).status, 400)
  assert.equal((await nobody.get('/api/me')).body.viewer, null)
  assert.equal((await nobody.get('/api/clubs')).status, 401)
})

test('a link opens a session once', { skip }, async () => {
  const asked = await organiser.post('/api/login', { email: 'Organiser@Example.org ' })
  const token = asked.body.link.split('#token=')[1]
  assert.equal((await organiser.post('/api/login/token', { token })).status, 200)
  assert.equal((await organiser.get('/api/me')).body.viewer.organiser, true)
  const second = client()
  assert.equal((await second.post('/api/login/token', { token })).status, 400)
  assert.equal((await second.post('/api/login/token', { token: 'made-up' })).status, 400)
})

test('a change without the header of the portal is refused', { skip }, async () => {
  const refused = await organiser.call('POST', '/api/clubs', { clubName: 'Forged' }, { header: false })
  assert.equal(refused.status, 403)
  assert.deepEqual((await organiser.get('/api/clubs')).body, [])
})

test('the organiser sets up clubs, their responsible persons and a competition', { skip }, async () => {
  clubA = (await organiser.post('/api/clubs', { clubName: 'Example Club A', city: 'Aarau' })).body.id
  clubB = (await organiser.post('/api/clubs', { clubName: 'Example Club B' })).body.id
  assert.equal((await organiser.post('/api/clubs', { clubName: 'Example Club A' })).status, 409)
  assert.equal((await organiser.put(`/api/clubs/${clubA}/contacts/responsible?invite=true`, { name: 'Anna Example', email: 'anna@example.org' })).status, 200)
  assert.equal((await organiser.put(`/api/clubs/${clubB}/contacts/responsible`, { name: 'Ben Example', email: 'ben@example.org' })).status, 200)
  const event = { eventName: 'Example Team Cup', eventDate: '2099-11-28', registrationDeadline: '2099-10-01', musicDeadline: '2099-11-01', definition, published: true }
  eventId = (await organiser.post('/api/events', event)).body.id
  assert.match(eventId, /^[0-9a-f-]{36}$/)
  assert.equal((await organiser.post('/api/events', { ...event, eventName: 'Other', definition: { ...definition, disciplines: [] } })).status, 400)
  assert.equal((await organiser.post('/api/events', { ...event, eventName: 'Hidden Cup', published: false })).status, 200)
  assert.equal(await anna.login('anna@example.org'), true)
  assert.equal(await ben.login('ben@example.org'), true)
})

test('a contact sees the own club and nothing of another one', { skip }, async () => {
  const clubs = (await anna.get('/api/clubs')).body
  assert.deepEqual(clubs.map((c: any) => c.clubName), ['Example Club A'])
  assert.equal(clubs[0].responsible.email, 'anna@example.org')
  assert.equal((await anna.get(`/api/clubs/${clubB}/persons`)).status, 404)
  assert.equal((await anna.post(`/api/clubs/${clubB}/persons`, person('Eve', '2012-01-01'))).status, 404)
  assert.equal((await anna.put(`/api/clubs/${clubB}`, { street: 'x' })).status, 404)
  assert.equal((await anna.get(`/api/clubs/${clubB}/events/${eventId}/registration`)).status, 404)
  assert.equal((await anna.post('/api/clubs', { clubName: 'Mine' })).status, 403)
  assert.equal((await anna.post('/api/events', {})).status, 403)
  assert.equal((await anna.get(`/api/events/${eventId}/overview`)).status, 403)
  assert.equal((await anna.get(`/api/events/${eventId}/registration.json`)).status, 403)
  // only the published competition
  assert.deepEqual((await anna.get('/api/events')).body.map((e: any) => e.eventName), ['Example Team Cup'])
  assert.equal((await organiser.get('/api/events')).body.length, 2)
})

test('the club names its deputy, not its responsible person and not its own name', { skip }, async () => {
  assert.equal((await anna.put(`/api/clubs/${clubA}/contacts/responsible`, { name: 'Somebody', email: 'somebody@example.org' })).status, 403)
  assert.equal((await anna.put(`/api/clubs/${clubA}/contacts/deputy`, { name: 'Dora Example', email: 'dora@example.org' })).status, 200)
  const dora = client()
  assert.equal(await dora.login('dora@example.org'), true)
  assert.deepEqual((await dora.get('/api/clubs')).body.map((c: any) => c.clubName), ['Example Club A'])
  await anna.put(`/api/clubs/${clubA}`, { clubName: 'Renamed', street: 'Hauptstrasse 1', zipCode: '5000', city: 'Aarau' })
  const [club] = (await anna.get('/api/clubs')).body
  assert.deepEqual([club.clubName, club.street, club.deputy.name], ['Example Club A', 'Hauptstrasse 1', 'Dora Example'])
  // a deputy who is removed is out at once
  assert.equal((await anna.del(`/api/clubs/${clubA}/contacts/deputy`)).status, 200)
  assert.deepEqual((await dora.get('/api/clubs')).body, [])
  assert.equal((await dora.get(`/api/clubs/${clubA}/persons`)).status, 404)
})

test('persons are checked', { skip }, async () => {
  for (const [name, birthDate] of [['Ada', '2015-03-01'], ['Bea', '2016-07-01'], ['Cleo', '2013-02-01'], ['Dana', '2000-05-05']]) {
    const created = await anna.post(`/api/clubs/${clubA}/persons`, person(name, birthDate))
    assert.equal(created.status, 200)
    people[name] = created.body.id
  }
  people.Zoe = (await ben.post(`/api/clubs/${clubB}/persons`, person('Zoe', '2015-01-01'))).body.id
  const url = `/api/clubs/${clubA}/persons`
  assert.equal((await anna.post(url, { ...person('X', '2015-01-01'), nationality: 'Schweiz' })).status, 400)
  assert.equal((await anna.post(url, person('X', '2999-01-01'))).status, 400)
  assert.equal((await anna.post(url, person('X', '2015-02-30'))).status, 400)
  assert.equal((await anna.post(url, { ...person('X', '2015-01-01'), firstName: ' ' })).status, 400)
  assert.equal((await anna.post(url, { ...person('X', '2015-01-01'), gender: 'unknown' })).status, 400)
  assert.equal((await anna.get(url)).body.length, 4)
  // a person of another club cannot be changed through the own club
  assert.equal((await anna.put(`${url}/${people.Zoe}`, person('Hacked', '2015-01-01'))).status, 404)
})

test('teams: only own persons, problems are told, a registration with problems is not submitted', { skip }, async () => {
  const url = `/api/clubs/${clubA}/events/${eventId}`
  assert.equal((await anna.post(`${url}/teams`, { discipline: 'show', teamName: 'Stars', ageClass: 'u12', memberIds: [people.Ada, people.Zoe] })).status, 400)
  assert.equal((await anna.post(`${url}/teams`, { discipline: 'chess', teamName: 'Stars', ageClass: null, memberIds: [] })).status, 400)
  teamId = (await anna.post(`${url}/teams`, { discipline: 'show', teamName: 'Stars', ageClass: 'u12', memberIds: [people.Ada, people.Bea, people.Cleo] })).body.id
  assert.equal((await anna.post(`${url}/teams`, { discipline: 'show', teamName: 'Stars', ageClass: 'u12', memberIds: [] })).status, 409)
  let registration = (await anna.get(`${url}/registration`)).body
  // born 2013, the competition is in 2099: far too old for u12
  assert.deepEqual(registration.teams[0].problems.map((p: any) => p.code), ['tooOld'])
  assert.equal((await anna.post(`${url}/submit`)).status, 400)
  assert.equal((await anna.put(`${url}/teams/${teamId}`, { discipline: 'show', teamName: 'Stars', ageClass: 'open', memberIds: [people.Ada, people.Bea, people.Cleo] })).status, 200)
  registration = (await anna.get(`${url}/registration`)).body
  assert.deepEqual([registration.teams[0].problems, registration.teams[0].memberIds.length, registration.editable], [[], 3, true])
  // the other club cannot touch the team
  assert.equal((await ben.put(`/api/clubs/${clubB}/events/${eventId}/teams/${teamId}`, { discipline: 'show', teamName: 'Taken', ageClass: 'open', memberIds: [] })).status, 404)
  assert.equal((await ben.del(`/api/clubs/${clubB}/events/${eventId}/teams/${teamId}`)).status, 404)
  assert.equal((await ben.del(`${url}/teams/${teamId}`)).status, 404)
})

test('judges, submitting, and a change after it', { skip }, async () => {
  const url = `/api/clubs/${clubA}/events/${eventId}`
  assert.equal((await anna.put(`${url}/judges/${people.Dana}`, { skills: ['Speed', 'Juggling'], availability: 'half' })).status, 400)
  assert.equal((await anna.put(`${url}/judges/${people.Zoe}`, { skills: ['Speed'], availability: 'half' })).status, 404)
  assert.equal((await anna.put(`${url}/judges/${people.Dana}`, { skills: ['Show', 'Speed'], availability: 'half', remark: 'only in the morning' })).status, 200)
  assert.equal((await anna.post(`${url}/submit`)).status, 200)
  let registration = (await anna.get(`${url}/registration`)).body
  assert.ok(registration.submittedAt)
  assert.deepEqual(registration.judges[0].skills, ['Speed', 'Show'])
  // the person is registered: it cannot be removed
  assert.equal((await anna.del(`/api/clubs/${clubA}/persons/${people.Dana}`)).status, 409)
  // a change by the club takes the submission back
  await anna.put(`${url}/judges/${people.Dana}`, { skills: ['Speed'], availability: 'full' })
  registration = (await anna.get(`${url}/registration`)).body
  assert.equal(registration.submittedAt, null)
  assert.equal((await anna.post(`${url}/submit`)).status, 200)
})

test('music: only for the parts with music, only sound files, only the own club gets it', { skip }, async () => {
  const url = `/api/clubs/${clubA}/events/${eventId}/teams/${teamId}/music/show`
  const file = Buffer.from('not really music, but bytes')
  assert.equal((await anna.call('PUT', `${url}?name=show.exe`, undefined, { raw: file })).status, 400)
  assert.equal((await anna.call('PUT', `${url}?name=`, undefined, { raw: file })).status, 400)
  const uploaded = await anna.call('PUT', `${url}?name=${encodeURIComponent('../../Stars Show.MP3')}`, undefined, { raw: file })
  assert.deepEqual([uploaded.status, uploaded.body.fileName, uploaded.body.bytes], [200, 'Stars Show.MP3', file.length])
  const got = await anna.get(url)
  assert.equal(got.status, 200)
  assert.ok((got.body as Buffer).equals(file))
  assert.match(got.headers.get('content-disposition') ?? '', /^attachment/)
  assert.equal((await ben.get(url)).status, 404)
  assert.equal((await ben.get(`/api/clubs/${clubB}/events/${eventId}/teams/${teamId}/music/show`)).status, 404)
  // the speed part of the show team has a track of the organiser, no music of the team
  assert.equal((await anna.call('PUT', `/api/clubs/${clubA}/events/${eventId}/teams/${teamId}/music/speed?name=a.mp3`, undefined, { raw: file })).status, 400)
  assert.equal((await organiser.get(url)).status, 200)
  const relay = (await anna.post(`/api/clubs/${clubA}/events/${eventId}/teams`, { discipline: 'relay', teamName: 'Fast two', ageClass: 'open', memberIds: [people.Ada, people.Bea] })).body.id
  assert.equal((await anna.call('PUT', `/api/clubs/${clubA}/events/${eventId}/teams/${relay}/music/relay?name=a.mp3`, undefined, { raw: file })).status, 400)
  const registration = (await anna.get(`/api/clubs/${clubA}/events/${eventId}/registration`)).body
  assert.deepEqual(registration.teams.map((t: any) => [t.teamName, t.musicWanted, t.music.map((m: any) => [m.part, m.fileName])]), [['Fast two', 0, []], ['Stars', 1, [['show', 'Stars Show.MP3']]]])
  assert.equal((await anna.post(`/api/clubs/${clubA}/events/${eventId}/submit`)).status, 200)
})

test('the organiser gets the overview and the registration file', { skip }, async () => {
  const overview = (await organiser.get(`/api/events/${eventId}/overview`)).body
  assert.equal(overview.rows.length, 1)
  const row = overview.rows[0]
  assert.deepEqual([row.clubName, row.participants, row.teams, row.judges, row.musicNeeded, row.musicUploaded, row.problems], ['Example Club A', 3, { show: 1, relay: 1 }, 1, 1, 1, 0])
  assert.ok(row.submittedAt)
  const file = (await organiser.get(`/api/events/${eventId}/registration.json`)).body
  assert.deepEqual([file.format, file.formatVersion, file.event.eventName, file.clubs.length], ['competition-registration', 1, 'Example Team Cup', 1])
  const club = file.clubs[0]
  assert.equal(club.responsible.email, 'anna@example.org')
  // the persons that are registered, without e-mail addresses
  assert.deepEqual(club.persons.map((p: any) => p.firstName).sort(), ['Ada', 'Bea', 'Cleo', 'Dana'])
  assert.equal('email' in club.persons[0], false)
  assert.deepEqual(club.teams.map((t: any) => [t.teamName, t.discipline, t.ageClass, t.memberIds.length, t.music]), [['Fast two', 'relay', 'open', 2, {}], ['Stars', 'show', 'open', 3, { show: 'Example Club A - Stars - show.mp3' }]])
  assert.deepEqual(club.judges, [{ personId: people.Dana, skills: ['Speed'], availability: 'full', participant: false, remark: null }])
})

test('the registrations with the music as one zip file', { skip }, async () => {
  assert.equal((await anna.get(`/api/events/${eventId}/registration.zip`)).status, 403)
  const zip = await organiser.get(`/api/events/${eventId}/registration.zip`)
  assert.equal(zip.status, 200)
  const entries = readZip(zip.body as Buffer)
  assert.deepEqual(entries.map(e => e.name), ['registration.json', 'music/Example Club A - Stars - show.mp3'])
  assert.equal(entries[1].data.toString(), 'not really music, but bytes')
  const file = JSON.parse(entries[0].data.toString())
  assert.equal(file.clubs[0].teams[1].music.show, 'Example Club A - Stars - show.mp3')
})

test('after the registration deadline the club reads, the organiser corrects, music still goes', { skip }, async () => {
  const [event] = (await organiser.get('/api/events')).body.filter((e: any) => e.id === eventId)
  // the competition is tomorrow, the registration closed yesterday, music until the day of the competition
  const offset = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
  assert.equal((await organiser.put(`/api/events/${eventId}`, { ...event, eventDate: offset(2), registrationDeadline: offset(-2), musicDeadline: null })).status, 200)
  const url = `/api/clubs/${clubA}/events/${eventId}`
  const registration = (await anna.get(`${url}/registration`)).body
  assert.deepEqual([registration.editable, registration.musicEditable], [false, true])
  const team = { discipline: 'show', teamName: 'Stars', ageClass: 'open', memberIds: [people.Ada, people.Bea] }
  assert.equal((await anna.put(`${url}/teams/${teamId}`, team)).status, 409)
  assert.equal((await anna.post(`${url}/teams`, { ...team, teamName: 'Late' })).status, 409)
  assert.equal((await anna.del(`${url}/teams/${teamId}`)).status, 409)
  assert.equal((await anna.del(`${url}/judges/${people.Dana}`)).status, 409)
  assert.equal((await anna.del(`${url}/submit`)).status, 409)
  assert.equal((await anna.put(`/api/clubs/${clubA}/persons/${people.Ada}`, person('Ada', '2010-01-01'))).status, 409)
  assert.equal((await anna.call('PUT', `${url}/teams/${teamId}/music/show?name=new.mp3`, undefined, { raw: Buffer.from('new') })).status, 200)
  // the organiser corrects, and the submission of the club stays
  assert.equal((await organiser.put(`${url}/teams/${teamId}`, team)).status, 200)
  assert.equal((await organiser.put(`/api/clubs/${clubA}/persons/${people.Ada}`, person('Ada', '2015-03-02'))).status, 200)
  assert.ok((await anna.get(`${url}/registration`)).body.submittedAt)
  // a discipline with teams cannot be dropped from the competition
  const without = { ...event, definition: { ...definition, disciplines: [definition.disciplines[0]] } }
  assert.equal((await organiser.put(`/api/events/${eventId}`, without)).status, 409)
  // nor a part for which music is uploaded
  const silent = { ...event, definition: { ...definition, disciplines: [{ ...definition.disciplines[0], parts: [{ key: 'show', name: 'Show', music: false }] }, definition.disciplines[1]] } }
  assert.equal((await organiser.put(`/api/events/${eventId}`, silent)).status, 409)
})

test('a competition that is not published does not exist for a club', { skip }, async () => {
  const hidden = (await organiser.get('/api/events')).body.find((e: any) => e.eventName === 'Hidden Cup').id
  assert.equal((await anna.get(`/api/clubs/${clubA}/events/${hidden}/registration`)).status, 404)
  assert.equal((await anna.post(`/api/clubs/${clubA}/events/${hidden}/teams`, { discipline: 'show', teamName: 'Early', ageClass: 'open', memberIds: [] })).status, 404)
  assert.equal((await organiser.get(`/api/clubs/${clubA}/events/${hidden}/registration`)).status, 200)
})

test('logging out ends the session', { skip }, async () => {
  assert.equal((await ben.post('/api/logout')).status, 200)
  assert.equal((await ben.get('/api/clubs')).status, 401)
})
