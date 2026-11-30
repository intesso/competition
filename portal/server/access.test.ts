import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canEditMusic, canEditRegistration, canSeeClub, canSeeEvent, canSetContact, today } from './access.ts'
import type { Viewer } from './access.ts'

const organiser: Viewer = { accountId: 'o', email: 'o@example.org', name: '', organiser: true, clubs: [] }
const contact: Viewer = { accountId: 'c', email: 'c@example.org', name: '', organiser: false, clubs: [{ clubId: 'club-1', role: 'responsible' }] }
const deputy: Viewer = { ...contact, accountId: 'd', clubs: [{ clubId: 'club-1', role: 'deputy' }] }
const event = { eventDate: '2027-03-20', registrationDeadline: '2027-02-01', musicDeadline: '2027-03-01', published: true }

test('a contact sees the own club and no other, an organiser every club', () => {
  assert.equal(canSeeClub(contact, 'club-1'), true)
  assert.equal(canSeeClub(deputy, 'club-1'), true)
  assert.equal(canSeeClub(contact, 'club-2'), false)
  assert.equal(canSeeClub(organiser, 'club-2'), true)
})

test('a competition that is not published is only seen by the organiser', () => {
  assert.equal(canSeeEvent(contact, { ...event, published: false }), false)
  assert.equal(canSeeEvent(contact, event), true)
  assert.equal(canSeeEvent(organiser, { ...event, published: false }), true)
})

test('teams and judges can be changed until the end of the deadline day', () => {
  assert.equal(canEditRegistration(contact, 'club-1', event, '2027-01-31'), true)
  assert.equal(canEditRegistration(contact, 'club-1', event, '2027-02-01'), true)
  assert.equal(canEditRegistration(contact, 'club-1', event, '2027-02-02'), false)
  assert.equal(canEditRegistration(contact, 'club-2', event, '2027-01-31'), false)
  assert.equal(canEditRegistration(contact, 'club-1', { ...event, published: false }, '2027-01-31'), false)
  assert.equal(canEditRegistration(organiser, 'club-1', event, '2027-03-19'), true)
})

test('music can be uploaded longer than teams can be changed', () => {
  assert.equal(canEditMusic(contact, 'club-1', event, '2027-02-20'), true)
  assert.equal(canEditMusic(contact, 'club-1', event, '2027-03-02'), false)
  assert.equal(canEditMusic(contact, 'club-1', { ...event, musicDeadline: null }, '2027-03-20'), true)
  assert.equal(canEditMusic(contact, 'club-1', { ...event, musicDeadline: null }, '2027-03-21'), false)
  assert.equal(canEditMusic(contact, 'club-2', event, '2027-02-20'), false)
})

test('the organiser names the responsible person, the club its deputy', () => {
  assert.equal(canSetContact(contact, 'club-1', 'deputy'), true)
  assert.equal(canSetContact(deputy, 'club-1', 'deputy'), true)
  assert.equal(canSetContact(contact, 'club-1', 'responsible'), false)
  assert.equal(canSetContact(contact, 'club-2', 'deputy'), false)
  assert.equal(canSetContact(organiser, 'club-2', 'responsible'), true)
})

test('today is a day in the time zone of the portal', () => {
  assert.equal(today(new Date('2027-01-31T23:30:00Z'), 'Europe/Zurich'), '2027-02-01')
  assert.equal(today(new Date('2027-01-31T22:30:00Z'), 'Europe/Zurich'), '2027-01-31')
})
