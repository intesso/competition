import { compareTables, orderByReferences, readSnapshotManifest, SNAPSHOT_FORMAT } from './snapshot'

jest.mock('../lib/db/database', () => ({ db: {}, sql: {} }))

describe('snapshot of the database', () => {
  test('a table comes after the tables it refers to', () => {
    const order = orderByReferences(
      ['RawPoint', 'Performance', 'Tournament', 'Organisation', 'Address'],
      [
        { child: 'RawPoint', parent: 'Performance' },
        { child: 'Performance', parent: 'Tournament' },
        { child: 'Performance', parent: 'Organisation' },
        { child: 'Tournament', parent: 'Organisation' },
        { child: 'Organisation', parent: 'Address' }
      ]
    )
    expect(order).toEqual(['Address', 'Organisation', 'Tournament', 'Performance', 'RawPoint'])
  })

  test('a table that refers to itself or to a table that is not part is no obstacle', () => {
    expect(orderByReferences(['B', 'A'], [{ child: 'A', parent: 'A' }, { child: 'B', parent: 'elsewhere' }])).toEqual(['A', 'B'])
  })

  test('tables that refer to each other in a circle are refused', () => {
    expect(() => orderByReferences(['A', 'B'], [{ child: 'A', parent: 'B' }, { child: 'B', parent: 'A' }])).toThrow('in a circle')
  })

  test('a snapshot fits a database with the same tables and columns', () => {
    const tables = [{ name: 'Tournament', columns: ['id', 'tournamentName'] }, { name: 'Slot', columns: ['id', 'slotNumber'] }]
    expect(compareTables(tables, [...tables].reverse())).toEqual([])
  })

  test('what differs is told: a table or a column on one side only', () => {
    const differences = compareTables(
      [{ name: 'Tournament', columns: ['id', 'tournamentName', 'hostId'] }, { name: 'Old', columns: ['id'] }],
      [{ name: 'Tournament', columns: ['id', 'tournamentName', 'rulesetId'] }, { name: 'New', columns: ['id'] }]
    )
    expect(differences).toEqual([
      '"Tournament": hostId in the snapshot and not in this database',
      '"Tournament": rulesetId in this database and not in the snapshot',
      'the table "Old" is in the snapshot and not in this database',
      'the table "New" is in this database and not in the snapshot'
    ])
  })

  test('only the manifest of a snapshot of this format is accepted', () => {
    const file = (content: unknown) => [{ name: 'snapshot.json', data: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)) }]
    expect(() => readSnapshotManifest([{ name: 'package.json', data: Buffer.from('{}') }])).toThrow('snapshot.json is missing')
    expect(() => readSnapshotManifest(file('no json'))).toThrow('is not JSON')
    expect(() => readSnapshotManifest(file({ format: 'competition-event-package' }))).toThrow('not the one of a snapshot')
    expect(() => readSnapshotManifest(file({ format: SNAPSHOT_FORMAT, formatVersion: 99, tables: [] }))).toThrow('format version 99')
    expect(readSnapshotManifest(file({ format: SNAPSHOT_FORMAT, formatVersion: 1, tables: [], reason: 'slot 3' })).reason).toBe('slot 3')
  })
})
