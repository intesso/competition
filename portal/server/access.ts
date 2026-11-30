// Who may see and change what. Every route asks here; nothing else decides about access.
//
// - An organiser sees and changes everything.
// - The responsible person of a club and the deputy see and change the data of their club, nothing of another club.
// - Teams and judges of a registration can be changed until the registration deadline, music until the music
//   deadline. After that the club reads its registration; changes go through the organiser.

export type ContactRole = 'responsible' | 'deputy'

export interface Viewer {
  accountId: string
  email: string
  name: string
  organiser: boolean
  clubs: { clubId: string, role: ContactRole }[]
}

export interface Deadlines {
  eventDate: string
  registrationDeadline: string
  musicDeadline: string | null
  published: boolean
}

// today as yyyy-mm-dd in the time zone of the portal (the deadlines are days)
export function today (now = new Date(), timeZone = process.env.TZ || 'Europe/Zurich'): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone }).format(now)
}

export const isContactOf = (viewer: Viewer, clubId: string) => viewer.clubs.some(c => c.clubId === clubId)

export const canSeeClub = (viewer: Viewer, clubId: string) => viewer.organiser || isContactOf(viewer, clubId)

export const canSeeEvent = (viewer: Viewer, event: Deadlines) => viewer.organiser || event.published

// teams and judges
export function canEditRegistration (viewer: Viewer, clubId: string, event: Deadlines, day: string): boolean {
  if (viewer.organiser) return true
  return isContactOf(viewer, clubId) && event.published && day <= event.registrationDeadline
}

export function canEditMusic (viewer: Viewer, clubId: string, event: Deadlines, day: string): boolean {
  if (viewer.organiser) return true
  return isContactOf(viewer, clubId) && event.published && day <= (event.musicDeadline ?? event.eventDate)
}

// The organiser names the responsible person; the contacts of a club name the deputy themselves.
export function canSetContact (viewer: Viewer, clubId: string, role: ContactRole): boolean {
  if (viewer.organiser) return true
  return role === 'deputy' && isContactOf(viewer, clubId)
}
