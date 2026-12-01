import { EXAMPLE_EVENT_DEFINITION as definition, RegistrationFile } from '../../build/registration'
import { checkSettings, defaultBlocks, fitBlocks, proposeSchedule, ScheduleSettings } from './schedule'
import { RegistrationMapping } from './starts'

const person = (id: string) => ({ id, firstName: id, lastName: 'Example', gender: 'f' as const, birthDate: '2015-01-01', nationality: 'CH', licenceNumber: null })
const team = (id: string, discipline: string, ageClass: string | null, memberIds: string[]) => ({ id, teamName: id, discipline, ageClass, memberIds, music: {} })
const club = (clubName: string, persons: string[], teams: ReturnType<typeof team>[]) => ({ clubName, street: null, zipCode: null, city: null, responsible: null, deputy: null, submittedAt: null, persons: persons.map(person), teams, judges: [] })
const file: RegistrationFile = {
  format: 'competition-registration',
  formatVersion: 1,
  exportedAt: '2027-10-16T08:00:00.000Z',
  event: { eventName: 'Example Team Cup', eventDate: '2027-11-27', definition },
  clubs: [
    club('Club A', ['a', 'b', 'c', 'd', 'e'], [team('Stars', 'show', 'u12', ['a', 'b']), team('Comets', 'show', 'u12', ['c', 'd']), team('Giants', 'show', 'u15', ['e', 'a']), team('Twins', 'du-relay', 'u12', ['a', 'c'])]),
    club('Club B', ['p', 'q', 'r', 's'], [team('Rockets', 'show', 'u12', ['p', 'q']), team('Masters', 'erso', null, ['r', 's']), team('Pair', 'du-relay', 'u12', ['p', 'r'])])
  ]
}
const mapping: RegistrationMapping = {
  groups: [
    { discipline: 'show', ageClass: 'u12', firstNumber: 401, categories: { 'speed-sr-relay': 'show-u12-sr', show: 'show-u12-show' } },
    { discipline: 'show', ageClass: 'u15', firstNumber: 301, categories: { 'speed-sr-relay': 'show-u15-sr', show: 'show-u15-show' } },
    { discipline: 'erso', ageClass: null, firstNumber: 1, categories: { 'speed-sr-relay': 'erso-sr', 'freestyle-sr-pair': 'erso-pair' } },
    { discipline: 'du-relay', ageClass: 'u12', firstNumber: 501, categories: { relay: 'du-u12' } }
  ],
  numbers: { Stars: 402, Comets: 401, Rockets: 403, Giants: 301, Masters: 1, Twins: 501, Pair: 502 }
}
const blocks = defaultBlocks(file, mapping, 4)
const settings: ScheduleSettings = { fields: ['F1', 'F2', 'F3', 'F4'], firstSlot: 1, startTime: '09:20', blocks: blocks.map(b => ({ ...b, minutesPerSlot: b.fieldsPerSlot > 1 ? 4 : 5 })) }
const brief = (proposal: ReturnType<typeof proposeSchedule>) => proposal.slots.map(s => `${s.slotNumber} ${s.time} ${s.block}: ${s.starts.map(x => `${x.locationName} ${x.performerName}`).join(', ')}`)

describe('a suggestion for slots and fields', () => {
  test('by default a counted part is one block on all fields, a part with music a block per group on one field', () => {
    expect(blocks.map(b => `${b.title} | ${b.fieldsPerSlot} | ${b.items.map(i => `${i.discipline} ${i.ageClass ?? '-'}`).join(', ')}`)).toEqual([
      'Speed Single Rope Relay | 4 | show u12, show u15, erso -',
      'Show u12 | 1 | show u12',
      'Show u15 | 1 | show u15',
      'ERSO: Freestyle Single Rope Pair | 1 | erso -',
      'Double Under Relay | 4 | du-relay u12'
    ])
  })

  test('the starts fill slot after slot, by discipline, age class and start number', () => {
    const proposal = proposeSchedule(file, mapping, settings)
    expect(brief(proposal)).toEqual([
      // Giants shares a person with Stars: it waits for the next slot, Masters moves up
      '1 09:20 Speed Single Rope Relay: F1 Comets, F2 Stars, F3 Rockets, F4 Masters',
      '2 09:24 Speed Single Rope Relay: F1 Giants',
      '3 09:28 Show u12: F1 Comets',
      '4 09:33 Show u12: F1 Stars',
      '5 09:38 Show u12: F1 Rockets',
      '6 09:43 Show u15: F1 Giants',
      '7 09:48 ERSO: Freestyle Single Rope Pair: F1 Masters',
      // Twins (a, c) and Pair (p, r) share nobody: one slot
      '8 09:53 Double Under Relay: F1 Twins, F2 Pair'
    ])
    expect(proposal.endTime).toBe('09:57')
    expect(proposal.warnings).toEqual(['without a category, so without a start: Show u12: Speed Double Dutch Relay; Show u15: Speed Double Dutch Relay; ERSO: Speed Double Dutch Relay; ERSO: Freestyle Single Rope Team; ERSO: Freestyle Double Dutch Single'])
    expect(proposal.slots[0].starts[0]).toMatchObject({ performanceName: 'show-u12-sr-Comets', categoryName: 'show-u12-sr', performerNumber: 401, slotNumber: 1, locationName: 'F1', clubName: 'Club A' })
  })

  test('the order of the blocks is the order of the programme; fewer fields make more slots', () => {
    const reordered: ScheduleSettings = { ...settings, firstSlot: 21, startTime: null, blocks: [{ ...settings.blocks[4], fieldsPerSlot: 1 }, settings.blocks[0]] }
    const proposal = proposeSchedule(file, mapping, reordered)
    expect(brief(proposal).slice(0, 3)).toEqual(['21 null Double Under Relay: F1 Twins', '22 null Double Under Relay: F1 Pair', '23 null Speed Single Rope Relay: F1 Comets, F2 Stars, F3 Rockets, F4 Masters'])
    expect(proposal.endTime).toBeNull()
    expect(proposal.warnings[1]).toBe('5 starts are in no block and stay without a slot (e.g. show-u12-show-Stars)')
  })

  test('only the starts that are asked for are placed', () => {
    const proposal = proposeSchedule(file, mapping, { ...settings, firstSlot: 40 }, start => start.performerName === 'Giants')
    expect(brief(proposal)).toEqual(['40 09:20 Speed Single Rope Relay: F1 Giants', '41 09:24 Show u15: F1 Giants'])
  })

  test('blocks that were arranged are kept; what is gone is dropped, what is new is added at the end', () => {
    const arranged = [{ ...blocks[4], minutesPerSlot: 2.5 }, { ...blocks[0], title: 'Speed', items: [...blocks[0].items, { discipline: 'show', ageClass: 'ü21', part: 'speed-sr-relay' }] }]
    const fitted = fitBlocks(arranged, blocks)
    expect(fitted.map(b => `${b.title} ${b.items.length} ${b.minutesPerSlot}`)).toEqual(['Double Under Relay 1 2.5', 'Speed 3 null', 'Show u12 1 null', 'Show u15 1 null', 'ERSO: Freestyle Single Rope Pair 1 null'])
    expect(fitBlocks(undefined, blocks)).toBe(blocks)
  })

  test('the settings are checked', () => {
    expect(checkSettings(settings)).toEqual([])
    expect(checkSettings({ blocks: [], fields: ['F1', 'F1'], firstSlot: 0, startTime: '9.20' })).toEqual(['a field is named twice', 'the first slot is a whole number, 1 or more', 'the start time is a time like 09:20'])
    expect(checkSettings({ ...settings, fields: ['F1'], blocks: [{ ...blocks[0], minutesPerSlot: 0 }] })).toEqual(['Speed Single Rope Relay: 4 fields at the same time, but only 1 are named', 'Speed Single Rope Relay: the minutes per slot are a number above 0'])
  })
})
