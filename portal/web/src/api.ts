// What the pages ask the server, and what they get.
import type { EventDefinition, TeamProblem } from '../../../shared/registration.ts'

export type ContactRole = 'responsible' | 'deputy'
export interface Viewer { accountId: string, email: string, name: string, organiser: boolean, clubs: { clubId: string, role: ContactRole }[] }
export interface Contact { name: string, email: string, lastLoginAt: string | null }
export interface Club { id: string, clubName: string, street: string | null, zipCode: string | null, city: string | null, responsible: Contact | null, deputy: Contact | null }
export interface Person { id: string, firstName: string, lastName: string, gender: 'f' | 'm' | 'x' | null, birthDate: string, nationality: string, licenceNumber: string | null, email: string | null }
export interface PortalEvent { id: string, eventName: string, eventDate: string, registrationDeadline: string, musicDeadline: string | null, definition: EventDefinition, published: boolean }
export interface Team { id: string, discipline: string, teamName: string, ageClass: string | null, memberIds: string[], music: { part: string, fileName: string, bytes: number, uploadedAt: string }[], musicWanted: number, problems: TeamProblem[] }
export interface Judge { personId: string, skills: string[], availability: 'half' | 'full' | null, remark: string | null }
export interface Registration {
  event: PortalEvent
  club: { id: string, clubName: string }
  persons: Person[]
  teams: Team[]
  judges: Judge[]
  doubleStarts: { personId: string, discipline: string, teamNames: string[] }[]
  submittedAt: string | null
  editable: boolean
  musicEditable: boolean
}
export interface OverviewRow { clubId: string, clubName: string, responsible: { name: string, email: string } | null, participants: number, teams: { [discipline: string]: number }, judges: number, musicNeeded: number, musicUploaded: number, problems: number, submittedAt: string | null }

async function call<T> (method: string, path: string, body?: unknown, file?: Blob): Promise<T> {
  const headers: Record<string, string> = {}
  // tells the server that the request comes from a page of the portal (see server/app.ts)
  if (method !== 'GET') headers['X-Portal'] = '1'
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(`/api${path}`, { method, headers, body: file ?? (body === undefined ? undefined : JSON.stringify(body)), credentials: 'same-origin' })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error?.message ?? 'Das hat nicht geklappt.')
  return data as T
}

const registration = (clubId: string, eventId: string) => `/clubs/${clubId}/events/${eventId}`

export const api = {
  me: () => call<{ viewer: Viewer | null, portalName: string }>('GET', '/me'),
  askForLink: (email: string) => call<{ sent: boolean, link?: string | null }>('POST', '/login', { email }),
  openSession: (token: string) => call<{ ok: boolean }>('POST', '/login/token', { token }),
  logout: () => call<{ ok: boolean }>('POST', '/logout', {}),

  clubs: () => call<Club[]>('GET', '/clubs'),
  createClub: (values: object) => call<{ id: string }>('POST', '/clubs', values),
  saveClub: (clubId: string, values: object) => call('PUT', `/clubs/${clubId}`, values),
  setContact: (clubId: string, role: ContactRole, values: { name: string, email: string }, invite: boolean) => call<{ link?: string | null }>('PUT', `/clubs/${clubId}/contacts/${role}${invite ? '?invite=true' : ''}`, values),
  removeContact: (clubId: string, role: ContactRole) => call('DELETE', `/clubs/${clubId}/contacts/${role}`),

  persons: (clubId: string) => call<Person[]>('GET', `/clubs/${clubId}/persons`),
  savePerson: (clubId: string, id: string | null, values: object) => call<Person>(id ? 'PUT' : 'POST', `/clubs/${clubId}/persons${id ? `/${id}` : ''}`, values),
  removePerson: (clubId: string, id: string) => call('DELETE', `/clubs/${clubId}/persons/${id}`),

  events: () => call<PortalEvent[]>('GET', '/events'),
  saveEvent: (id: string | null, values: object) => call(id ? 'PUT' : 'POST', `/events${id ? `/${id}` : ''}`, values),
  overview: (eventId: string) => call<{ event: PortalEvent, rows: OverviewRow[] }>('GET', `/events/${eventId}/overview`),
  exportUrl: (eventId: string, withMusic: boolean) => `/api/events/${eventId}/registration.${withMusic ? 'zip' : 'json'}`,

  registration: (clubId: string, eventId: string) => call<Registration>('GET', `${registration(clubId, eventId)}/registration`),
  saveTeam: (clubId: string, eventId: string, id: string | null, values: object) => call(id ? 'PUT' : 'POST', `${registration(clubId, eventId)}/teams${id ? `/${id}` : ''}`, values),
  removeTeam: (clubId: string, eventId: string, id: string) => call('DELETE', `${registration(clubId, eventId)}/teams/${id}`),
  saveJudge: (clubId: string, eventId: string, personId: string, values: object) => call('PUT', `${registration(clubId, eventId)}/judges/${personId}`, values),
  removeJudge: (clubId: string, eventId: string, personId: string) => call('DELETE', `${registration(clubId, eventId)}/judges/${personId}`),
  uploadMusic: (clubId: string, eventId: string, teamId: string, part: string, file: File) => call('PUT', `${registration(clubId, eventId)}/teams/${teamId}/music/${part}?name=${encodeURIComponent(file.name)}`, undefined, file),
  removeMusic: (clubId: string, eventId: string, teamId: string, part: string) => call('DELETE', `${registration(clubId, eventId)}/teams/${teamId}/music/${part}`),
  musicUrl: (clubId: string, eventId: string, teamId: string, part: string) => `/api${registration(clubId, eventId)}/teams/${teamId}/music/${part}`,
  submit: (clubId: string, eventId: string) => call('POST', `${registration(clubId, eventId)}/submit`, {}),
  withdraw: (clubId: string, eventId: string) => call('DELETE', `${registration(clubId, eventId)}/submit`)
}
