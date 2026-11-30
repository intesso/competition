import { EXAMPLE_EVENT_DEFINITION as definition, RegistrationFile } from '../../build/registration'
import { assignNumbers, checkMapping, compareWithPlan, completeMapping, groupsOf, planTemplateCsv, RegistrationMapping, startsOf, suggestCategory, teamsOf } from './starts'

// the names of the categories of a team championship, as in master-data
const names = [
  ...['u12', 'u15', 'u21', 'ü21'].flatMap(g => [`team-${g}-teamShow-speed-doubleDutchRelay`, `team-${g}-teamShow-speed-singleRopeRelay`, `team-${g}-teamShow-teamShow-teamShow`, `team-${g}-doubleUnder-speed-doubleUnderRelay`]),
  ...['open', 'overall'].flatMap(g => [`team-${g}-erso-speed-doubleDutchRelay`, `team-${g}-erso-speed-singleRopeRelay`, `team-${g}-erso-freestyle-singleRopePair`, `team-${g}-erso-freestyle-singleRopeTeam`, `team-${g}-erso-freestyle-doubleDutchSingle`])
]
const categories = names.map(categoryName => ({ categoryName, group: categoryName.split('-')[1] }))
const [show, erso, relay] = definition.disciplines

const person = (id: string, firstName: string) => ({ id, firstName, lastName: 'Example', gender: 'f' as const, birthDate: '2015-01-01', nationality: 'CH', licenceNumber: null })
const team = (id: string, teamName: string, discipline: string, ageClass: string | null, music: { [part: string]: string } = {}) => ({ id, teamName, discipline, ageClass, memberIds: ['p1', 'p2'], music })
const club = (clubName: string, teams: ReturnType<typeof team>[]) => ({ clubName, street: null, zipCode: null, city: null, responsible: null, deputy: null, submittedAt: null, persons: [person('p1', 'Ada'), person('p2', 'Bea')], teams, judges: [] })
const file: RegistrationFile = {
  format: 'competition-registration',
  formatVersion: 1,
  exportedAt: '2027-10-16T08:00:00.000Z',
  event: { eventName: 'Example Team Cup', eventDate: '2027-11-27', definition },
  clubs: [
    club('Club A', [team('a1', 'Stars', 'show', 'u12', { show: 'Club A - Stars - show.mp3' }), team('a2', 'Comets', 'show', 'u12'), team('a3', 'Twins', 'du-relay', 'u12')]),
    club('Club B', [team('b1', 'Rockets', 'show', 'u12'), team('b2', 'Twins', 'show', 'u15'), team('b3', 'Masters', 'erso', null)])
  ]
}

describe('from registrations to starts', () => {
  test('the groups of a registration, in the order of the definition', () => {
    expect(groupsOf(file)).toEqual([
      { discipline: 'show', ageClass: 'u12', teams: 3 },
      { discipline: 'show', ageClass: 'u15', teams: 1 },
      { discipline: 'erso', ageClass: null, teams: 1 },
      { discipline: 'du-relay', ageClass: 'u12', teams: 1 }
    ])
  })

  test('a category is suggested when the words of its name fit one category only', () => {
    expect(suggestCategory(show, 'speed-dd-relay', 'u12', categories)).toBe('team-u12-teamShow-speed-doubleDutchRelay')
    expect(suggestCategory(show, 'speed-sr-relay', 'u15', categories)).toBe('team-u15-teamShow-speed-singleRopeRelay')
    expect(suggestCategory(show, 'show', 'ü21', categories)).toBe('team-ü21-teamShow-teamShow-teamShow')
    expect(suggestCategory(relay, 'relay', 'u21', categories)).toBe('team-u21-doubleUnder-speed-doubleUnderRelay')
    // without an age class "open" and "overall" fit equally: the organiser chooses
    expect(suggestCategory(erso, 'freestyle-sr-pair', null, categories)).toBeNull()
    expect(suggestCategory(erso, 'freestyle-sr-pair', null, categories.filter(c => c.group === 'open'))).toBe('team-open-erso-freestyle-singleRopePair')
    expect(suggestCategory(show, 'show', 'u99', categories)).toBeNull()
  })

  test('a mapping keeps what is stored and suggests the rest', () => {
    const stored: RegistrationMapping = { groups: [{ discipline: 'show', ageClass: 'u12', categories: { show: 'team-u12-teamShow-teamShow-teamShow' }, firstNumber: 401 }, { discipline: 'show', ageClass: 'u21', categories: {}, firstNumber: 201 }], numbers: { a1: 401 } }
    const mapping = completeMapping(file, stored, categories)
    expect(mapping.groups.map(g => `${g.discipline} ${g.ageClass} ${Object.keys(g.categories).length} ${g.firstNumber}`)).toEqual(['show u12 1 401', 'show u15 3 null', 'erso null 0 null', 'du-relay u12 1 null', 'show u21 0 201'])
    expect(mapping.numbers).toEqual({ a1: 401 })
    expect(completeMapping(file, null, categories).groups[0].categories).toEqual({
      'speed-dd-relay': 'team-u12-teamShow-speed-doubleDutchRelay',
      'speed-sr-relay': 'team-u12-teamShow-speed-singleRopeRelay',
      show: 'team-u12-teamShow-teamShow-teamShow'
    })
  })

  test('a mapping is checked against the definition and the ruleset', () => {
    const group = { discipline: 'show', ageClass: 'u12', firstNumber: 401 }
    expect(checkMapping(definition, [{ ...group, categories: { show: names[2] } }], names)).toEqual([])
    expect(checkMapping(definition, [{ ...group, categories: { show: 'no-such-category' } }], names)).toEqual(['show u12, show: the ruleset of the tournament has no category "no-such-category"'])
    expect(checkMapping(definition, [{ ...group, categories: { juggling: names[2] } }], names)).toEqual(['show u12: the discipline has no part "juggling"'])
    expect(checkMapping(definition, [{ ...group, categories: { show: names[2], 'speed-dd-relay': names[2] } }], names)).toEqual([`show u12: show and speed-dd-relay are both "${names[2]}"`])
    expect(checkMapping(definition, [{ ...group, firstNumber: 0, categories: {} }], names)).toEqual(['show u12: the first start number is a whole number, 1 or more'])
    expect(checkMapping(definition, [{ discipline: 'chess', ageClass: null, firstNumber: null, categories: {} }], names)).toEqual(['chess: the competition has no discipline "chess"'])
  })

  const mapping = completeMapping(file, null, categories)
  mapping.groups[2].categories = { 'freestyle-sr-pair': 'team-open-erso-freestyle-singleRopePair' }

  test('a team starts once per part that is mapped; a name two teams have is told apart', () => {
    expect(teamsOf(file, mapping).map(t => t.performerName)).toEqual(['Stars', 'Comets', 'Twins (DU Relay)', 'Rockets', 'Twins (Show)', 'Masters'])
    expect(teamsOf(file, mapping)[0].members).toEqual(['Ada Example', 'Bea Example'])
    const { starts, unmapped } = startsOf(file, mapping)
    expect(starts.filter(s => s.teamId === 'a1').map(s => [s.part, s.performanceName, s.music])).toEqual([
      ['speed-dd-relay', 'team-u12-teamShow-speed-doubleDutchRelay-Stars', null],
      ['speed-sr-relay', 'team-u12-teamShow-speed-singleRopeRelay-Stars', null],
      ['show', 'team-u12-teamShow-teamShow-teamShow-Stars', 'Club A - Stars - show.mp3']
    ])
    expect(starts.filter(s => s.teamId === 'b3').map(s => s.categoryName)).toEqual(['team-open-erso-freestyle-singleRopePair'])
    expect(starts).toHaveLength(3 * 3 + 3 + 1 + 1)
    expect(unmapped).toEqual(['ERSO: Speed Double Dutch Relay', 'ERSO: Speed Single Rope Relay', 'ERSO: Freestyle Single Rope Team', 'ERSO: Freestyle Double Dutch Single'])
  })

  test('start numbers: the clubs take turns, a team keeps its number, a new team gets the next free one', () => {
    const numbered: RegistrationMapping = { ...mapping, groups: mapping.groups.map(g => ({ ...g, firstNumber: g.discipline === 'show' && g.ageClass === 'u12' ? 401 : g.discipline === 'du-relay' ? 501 : null })) }
    // Club A: Comets, Stars; Club B: Rockets -> Comets, Rockets, Stars
    expect(assignNumbers(file, numbered)).toEqual({ a2: 401, b1: 402, a1: 403, a3: 501 })
    const kept: RegistrationMapping = { ...numbered, numbers: { a1: 401, a3: 402 } }
    // 401 and 402 are taken (402 by a team of another group): the next free numbers follow
    expect(assignNumbers(file, kept)).toEqual({ a1: 401, a3: 402, a2: 403, b1: 404 })
    expect(assignNumbers(file, kept, true)).toEqual({ a2: 401, b1: 402, a1: 403, a3: 501 })
    // the number of a team that withdrew stays its number
    expect(assignNumbers(file, { ...numbered, numbers: { withdrawn: 401 } })).toEqual({ withdrawn: 401, a2: 402, b1: 403, a1: 404, a3: 501 })
  })

  const judges = [{ judgeId: 'J1', judgeName: 'Judge One', criteriaName: 'speed' }, { judgeId: 'J2', judgeName: 'Judge Two', criteriaName: 'speed' }]
  const plan = [
    { performanceId: 'x1', performanceName: 'team-u12-teamShow-speed-doubleDutchRelay-Stars', slotNumber: 3, locationName: 'F1', categoryName: 'team-u12-teamShow-speed-doubleDutchRelay', performerName: 'Stars', performerNumber: 403, clubName: 'Club A', judges },
    { performanceId: 'x2', performanceName: 'team-u12-teamShow-teamShow-teamShow-Gone', slotNumber: 9, locationName: 'F1', categoryName: 'team-u12-teamShow-teamShow-teamShow', performerName: 'Gone', performerNumber: 499, clubName: 'Club C', judges: [] }
  ]

  test('the starts against the plan: planned, not planned yet, and planned without a registration', () => {
    const { starts } = startsOf(file, mapping)
    const comparison = compareWithPlan(starts, plan)
    expect(comparison.scheduled.map(s => [s.performanceName, s.slotNumber, s.locationName, s.performanceId])).toEqual([['team-u12-teamShow-speed-doubleDutchRelay-Stars', 3, 'F1', 'x1']])
    expect(comparison.unscheduled).toHaveLength(starts.length - 1)
    expect(comparison.notRegistered).toEqual([{ performanceName: 'team-u12-teamShow-teamShow-teamShow-Gone', performerName: 'Gone', categoryName: 'team-u12-teamShow-teamShow-teamShow', slotNumber: 9 }])
  })

  test('the plan to fill in: what is planned with its judges, the rest with empty slot and field', () => {
    const { starts } = startsOf(file, { ...mapping, numbers: { a1: 403, a2: 401 } })
    const lines = planTemplateCsv('Example Team Cup', starts.filter(s => s.teamId === 'a1' || s.teamId === 'a2'), plan).trim().split('\r\n')
    expect(lines[0]).toBe('tournamentName,slotNumber,locationName,categoryName,performerName,performerNumber,clubName,performanceName,judgeDevice,judgeName,criteriaName')
    expect(lines.slice(1)).toEqual([
      'Example Team Cup,,,team-u12-teamShow-speed-doubleDutchRelay,Comets,401,Club A,team-u12-teamShow-speed-doubleDutchRelay-Comets,,,',
      'Example Team Cup,3,F1,team-u12-teamShow-speed-doubleDutchRelay,Stars,403,Club A,team-u12-teamShow-speed-doubleDutchRelay-Stars,J1,Judge One,speed',
      'Example Team Cup,3,F1,team-u12-teamShow-speed-doubleDutchRelay,Stars,403,Club A,team-u12-teamShow-speed-doubleDutchRelay-Stars,J2,Judge Two,speed',
      'Example Team Cup,,,team-u12-teamShow-speed-singleRopeRelay,Comets,401,Club A,team-u12-teamShow-speed-singleRopeRelay-Comets,,,',
      'Example Team Cup,,,team-u12-teamShow-speed-singleRopeRelay,Stars,403,Club A,team-u12-teamShow-speed-singleRopeRelay-Stars,,,',
      'Example Team Cup,,,team-u12-teamShow-teamShow-teamShow,Comets,401,Club A,team-u12-teamShow-teamShow-teamShow-Comets,,,',
      'Example Team Cup,,,team-u12-teamShow-teamShow-teamShow,Stars,403,Club A,team-u12-teamShow-teamShow-teamShow-Stars,,,'
    ])
  })
})
