import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ageInYear, birthYears, checkEventDefinition, checkTeam, doubleStarts, EXAMPLE_EVENT_DEFINITION as definition, musicParts, youngestAgeClass } from './registration.ts'

const EVENT = '2026-11-28'
const member = (id: string, birthDate: string) => ({ id, birthDate })
const check = (...args: Parameters<typeof checkTeam>) => checkTeam(...args).map(p => p.message)
const codes = (...args: Parameters<typeof checkTeam>) => checkTeam(...args).map(p => p.code)

test('the age classes go by the year of birth, not by the birthday', () => {
  assert.equal(ageInYear('2015-12-31', EVENT), 11)
  assert.equal(ageInYear('2015-01-01', EVENT), 11)
  assert.equal(ageInYear('2014-12-31', EVENT), 12)
})

test('a team belongs to the age class of its oldest member', () => {
  const classes = definition.ageClasses
  assert.equal(youngestAgeClass(classes, EVENT, ['2015-03-01', '2018-07-01'])?.name, 'u12')
  assert.equal(youngestAgeClass(classes, EVENT, ['2015-03-01', '2014-07-01'])?.name, 'u15')
  assert.equal(youngestAgeClass(classes, EVENT, ['2006-01-01', '2012-01-01'])?.name, 'u21')
  assert.equal(youngestAgeClass(classes, EVENT, ['2005-12-31'])?.name, 'ü21')
  assert.equal(youngestAgeClass(classes, EVENT, []), null)
})

test('the years of birth of a class follow from the year of the competition', () => {
  assert.deepEqual(birthYears(definition.ageClasses, EVENT, 'u12'), { from: 2015, to: null })
  assert.deepEqual(birthYears(definition.ageClasses, EVENT, 'u15'), { from: 2012, to: 2014 })
  assert.deepEqual(birthYears(definition.ageClasses, EVENT, 'u21'), { from: 2006, to: 2011 })
  assert.deepEqual(birthYears(definition.ageClasses, EVENT, 'ü21'), { from: null, to: 2005 })
  assert.equal(birthYears(definition.ageClasses, EVENT, 'u99'), null)
})

test('a team may start in an older class than it needs, never in a younger one', () => {
  const members = [member('a', '2014-05-01'), member('b', '2015-05-01'), member('c', '2016-05-01'), member('d', '2016-06-01')]
  assert.deepEqual(check(definition, EVENT, { teamName: 'Team', discipline: 'show', ageClass: 'u15', members }), [])
  assert.deepEqual(check(definition, EVENT, { teamName: 'Team', discipline: 'show', ageClass: 'u21', members }), [])
  assert.deepEqual(check(definition, EVENT, { teamName: 'Team', discipline: 'show', ageClass: 'u12', members }), ['the oldest member is too old for u12: the team starts in u15 or older'])
})

test('size, name, class and members of a team are checked', () => {
  const two = [member('a', '2010-01-01'), member('b', '2011-01-01')]
  assert.deepEqual(check(definition, EVENT, { teamName: 'Relay', discipline: 'du-relay', ageClass: 'u21', members: two }), [])
  assert.deepEqual(check(definition, EVENT, { teamName: 'Relay', discipline: 'du-relay', ageClass: 'u21', members: [...two, member('c', '2011-01-01')] }), ['DU Relay allows at most 2 members, the team has 3'])
  assert.deepEqual(check(definition, EVENT, { teamName: ' ', discipline: 'show', ageClass: null, members: [two[0], two[0]] }), ['the team has no name', 'a person is in the team twice', 'Show needs at least 4 members, the team has 2', 'the age class is missing'])
  assert.deepEqual(check(definition, EVENT, { teamName: 'X', discipline: 'erso', ageClass: 'u21', members: [...two, member('c', '2000-01-01'), member('d', '1999-01-01')] }), ['ERSO has no age classes'])
  assert.deepEqual(check(definition, EVENT, { teamName: 'X', discipline: 'chess', ageClass: null, members: [] }), ['unknown discipline "chess"'])
  assert.deepEqual(codes(definition, EVENT, { teamName: ' ', discipline: 'show', ageClass: 'u99', members: [two[0], two[0]] }), ['noName', 'duplicateMember', 'tooFewMembers', 'unknownAgeClass'])
})

test('a person in two teams of one discipline is found, in two disciplines it is fine', () => {
  const a = member('a', '2010-01-01')
  const teams = [
    { teamName: 'Show 1', discipline: 'show', ageClass: 'u21', members: [a] },
    { teamName: 'Show 2', discipline: 'show', ageClass: 'u21', members: [a] },
    { teamName: 'Relay', discipline: 'du-relay', ageClass: 'u21', members: [a] }
  ]
  assert.deepEqual(doubleStarts(teams), [{ discipline: 'show', personId: 'a', teamNames: ['Show 1', 'Show 2'] }])
})

test('the definition of a competition is checked', () => {
  assert.deepEqual(checkEventDefinition(definition), [])
  assert.deepEqual(checkEventDefinition({}), ['ageClasses is missing', 'disciplines are missing', 'judgeSkills is a list of names'])
  const wrongOrder = { ...definition, ageClasses: [{ name: 'u15', maxAge: 14 }, { name: 'u12', maxAge: 11 }] }
  assert.deepEqual(checkEventDefinition(wrongOrder), ['age class u12: the classes go from the youngest to the oldest'])
  const show = definition.disciplines[0]
  const wrongSize = { ...definition, disciplines: [{ ...show, minMembers: 5, maxMembers: 4 }] }
  assert.deepEqual(checkEventDefinition(wrongSize), ['discipline show: minMembers and maxMembers are whole numbers, 1 or more, min not above max'])
  assert.deepEqual(checkEventDefinition({ ...definition, disciplines: [{ ...show, key: 'Show!' }] }), ['discipline Show!: key is made of a-z, 0-9 and -'])
  assert.deepEqual(checkEventDefinition({ ...definition, disciplines: [{ ...show, parts: [] }] }), ['discipline show: parts are missing (what a team shows, at least one)'])
  const twice = [{ key: 'show', name: 'Show', music: true }, { key: 'show', name: 'Show again', music: 'yes' }]
  assert.deepEqual(checkEventDefinition({ ...definition, disciplines: [{ ...show, parts: twice }] }), ['discipline show, part show: music is true or false', 'discipline show: a part key is used twice'])
})

test('the parts of a discipline with music', () => {
  assert.deepEqual(musicParts(definition.disciplines[0]).map(p => p.key), ['show'])
  assert.deepEqual(musicParts(definition.disciplines[1]).map(p => p.key), ['freestyle-sr-pair', 'freestyle-sr-team', 'freestyle-dd-single'])
  assert.deepEqual(musicParts(definition.disciplines[2]), [])
  assert.deepEqual(musicParts(undefined), [])
})
