import { checkJudging, defaultPanel, JudgeInfo, StartToJudge, suggestJudges } from './judges'

const judge = (name: string, clubName: string, skills: string[], availability: JudgeInfo['availability'] = 'full'): JudgeInfo => ({ personId: name, name, clubName, skills, availability })
const start = (slotNumber: number, locationName: string, team: string, clubName: string, values: Partial<StartToJudge> = {}): StartToJudge => ({ performanceName: `${team} ${slotNumber}`, slotNumber, locationName, clubName, memberIds: [], block: 0, criteria: ['speed'], locked: false, ...values })
const speedPanel = [{ criteriaName: 'speed', judges: 2, skill: 'Speed' }]
const showPanel = [{ criteriaName: 'presentation', judges: 2, skill: 'Show Präsentation' }, { criteriaName: 'difficulty', judges: 1, skill: null }]
const settings = { devices: 6, buffer: 1 }
const fields = ['F1', 'F2']
const brief = (seats: { device: string, criteriaName: string, judgeName: string | null }[]) => seats.map(s => `${s.device} ${s.judgeName ?? '-'}`).join(', ')

describe('a suggestion for the judges', () => {
  test('to start from: three judges per criteria, with the skill that names it', () => {
    const skills = ['Speed', 'Show Level', 'Show Präsentation', 'ERSO Level', 'DU Relay']
    expect(defaultPanel(['speed'], skills)).toEqual([{ criteriaName: 'speed', judges: 3, skill: 'Speed' }])
    expect(defaultPanel(['level', 'presentation'], skills, 'ERSO: Freestyle')).toEqual([{ criteriaName: 'level', judges: 3, skill: 'ERSO Level' }, { criteriaName: 'presentation', judges: 3, skill: null }])
    expect(defaultPanel(['level'], skills, 'Show u12')[0].skill).toBe('Show Level')
  })

  const crew = [judge('Ada', 'Club A', ['Speed']), judge('Ben', 'Club B', ['Speed']), judge('Cleo', 'Club C', ['Speed']), judge('Dan', 'Club D', ['Speed']), judge('Eve', 'Club A', ['Show Präsentation'])]

  test('the fields of a slot share the devices in their order, and a judge keeps the device through the block', () => {
    const starts = [start(1, 'F1', 'Stars', 'Club X'), start(1, 'F2', 'Comets', 'Club X'), start(2, 'F2', 'Giants', 'Club X'), start(2, 'F1', 'Rockets', 'Club X')]
    const { seats, load, warnings } = suggestJudges(starts, [speedPanel], ['Speed'], crew, settings, fields)
    expect(brief(seats['Stars 1'])).toBe('J1 Ada, J2 Ben')
    expect(brief(seats['Comets 1'])).toBe('J3 Cleo, J4 Dan')
    expect(brief(seats['Rockets 2'])).toBe('J1 Ada, J2 Ben')
    expect(brief(seats['Giants 2'])).toBe('J3 Cleo, J4 Dan')
    expect(load.map(l => `${l.name} ${l.slots}`)).toEqual(['Ada 2', 'Ben 2', 'Cleo 2', 'Dan 2', 'Eve 0'])
    expect(warnings).toEqual(['1 judges are not used: Eve'])
  })

  test('a judge who starts now or in the next slot is not seated, and comes back after', () => {
    const starts = [start(1, 'F1', 'Stars', 'Club X'), start(2, 'F1', 'Comets', 'Club X', { memberIds: ['Ada'] }), start(3, 'F1', 'Giants', 'Club X')]
    const { seats } = suggestJudges(starts, [speedPanel], ['Speed'], crew.slice(0, 3), settings, fields)
    // Ada starts in slot 2: she gets ready in slot 1
    expect(brief(seats['Stars 1'])).toBe('J1 Ben, J2 Cleo')
    expect(brief(seats['Comets 2'])).toBe('J1 Ben, J2 Cleo')
    expect(brief(seats['Giants 3'])).toBe('J1 Ben, J2 Cleo')
    const tight = suggestJudges(starts, [speedPanel], ['Speed'], crew.slice(0, 2), { devices: 6, buffer: 0 }, fields)
    expect(brief(tight.seats['Stars 1'])).toBe('J1 Ada, J2 Ben')
    expect(brief(tight.seats['Comets 2'])).toBe('J1 -, J2 Ben')
    expect(brief(tight.seats['Giants 3'])).toBe('J1 Ada, J2 Ben')
    expect(tight.warnings).toEqual(['Speed: 1 seats have a device and no judge (nobody with the skill is free)'])
  })

  test('a judge of another club comes first, then who has judged least', () => {
    const starts = [start(1, 'F1', 'Stars', 'Club A'), start(2, 'F1', 'Comets', 'Club B', { block: 1 })]
    const { seats } = suggestJudges(starts, [[{ ...speedPanel[0], judges: 1 }], [{ ...speedPanel[0], judges: 1 }]], ['Speed 1', 'Speed 2'], crew.slice(0, 3), settings, fields)
    // Ada is of the club of Stars; in the next block Ben has judged already and is of the club of Comets
    expect(brief(seats['Stars 1'])).toBe('J1 Ben')
    expect(brief(seats['Comets 2'])).toBe('J1 Ada')
  })

  test('a panel with several criteria: the skill decides, a criteria without skill takes anybody', () => {
    const starts = [start(5, 'F1', 'Stars', 'Club X', { criteria: ['presentation', 'difficulty'] })]
    const { seats, warnings } = suggestJudges(starts, [showPanel], ['Show'], crew, settings, fields)
    expect(seats['Stars 5']).toEqual([
      { device: 'J1', criteriaName: 'presentation', judgeName: 'Eve' },
      { device: 'J2', criteriaName: 'presentation', judgeName: null },
      { device: 'J3', criteriaName: 'difficulty', judgeName: 'Ada' }
    ])
    expect(warnings[0]).toBe('Show: 1 seats have a device and no judge (nobody with the skill is free)')
  })

  test('too few devices are told; a judged start and a judge for half a day', () => {
    const starts = [start(1, 'F1', 'Stars', 'Club X'), start(1, 'F2', 'Comets', 'Club X'), start(2, 'F1', 'Giants', 'Club X', { locked: true }), start(3, 'F1', 'Rockets', 'Club X'), start(4, 'F1', 'Pair', 'Club X')]
    const half = [judge('Ada', 'Club A', ['Speed'], 'half'), judge('Ben', 'Club B', ['Speed']), judge('Cleo', 'Club C', ['Speed'])]
    const { seats, warnings } = suggestJudges(starts, [speedPanel], ['Speed'], half, { devices: 3, buffer: 0 }, fields)
    expect(brief(seats['Stars 1'])).toBe('J1 Ada, J2 Ben')
    expect(brief(seats['Comets 1'])).toBe('J3 Cleo')
    expect(seats['Giants 2']).toBeUndefined()
    // four slots: Ada judges two of them at most
    expect(brief(seats['Rockets 3'])).toBe('J1 Ada, J2 Ben')
    expect(brief(seats['Pair 4'])).toBe('J1 Cleo, J2 Ben')
    expect(warnings).toEqual(['Speed: its fields need 4 devices, there are 3. The judges beyond are missing'])
  })

  test('the settings are checked', () => {
    expect(checkJudging(settings, [speedPanel], ['Speed'])).toEqual([])
    expect(checkJudging({ devices: 0, buffer: -1 }, [[{ criteriaName: 'speed', judges: 1.5, skill: null }]], ['Speed'])).toEqual(['the number of devices is a whole number, 1 or more', 'the slots to get ready are a whole number, 0 or more', 'Speed, speed: the number of judges is a whole number, 0 or more'])
  })
})
