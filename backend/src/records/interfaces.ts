export interface CompetitionRecord {
  id: string
  categoryId: string
  categoryName?: string
  recordName: string
  recordGroup: string
  recordCondition: string | null
  recordValue: number
  recordUnit: string
  teamName: string | null
  clubName: string | null
  athletes: string | null
  eventName: string
  tournamentId: string | null
  performanceId: string | null
  // the list the record belongs to, and how a record of that list is called (e.g. "Schweizer Rekord")
  recordListId: string | null
  recordListName?: string
  recordLabel?: string
  createdAt: Date | null
  // true for the best (current) record of its category + recordGroup
  current?: boolean
}

export interface RecordHolder {
  value: number
  teamName: string | null
  clubName: string | null
  eventName: string
}

// A record broken in the given tournament, derived live from the category points.
export interface NewCompetitionRecord {
  key: string // `${performanceId}|${recordListId}|${recordGroup}`
  recordListId: string | null
  recordListName: string
  // how a record of this list is called, e.g. "Schweizer Rekord"
  recordLabel: string
  categoryId: string
  categoryName: string
  recordName: string
  recordGroup: string
  recordCondition: string | null
  recordUnit: string
  value: number
  improvement: number
  previous: RecordHolder
  performanceId: string
  performanceName: string
  performerName: string
  clubName: string
  slotNumber: number | null
  locationName: string
  achievedAt: string
  // false when a later performance in this tournament broke it again
  stillRecord: boolean
  confirmed: boolean
  confirmedRecordId: string | null
}

export interface ConfirmRecordInput {
  performanceId: string
  recordGroup: string
  // needed when the same record group exists in more than one list
  recordListId?: string | null
}

export interface RecordList {
  id: string
  // the organisation the list belongs to, null: it applies to every tournament
  organiserId: string | null
  organiserName?: string
  recordListName: string
  recordLabel: string
}

export interface RecordListInput {
  recordListName?: string
  recordLabel?: string
  organiserId?: string | null
}

export interface IRecordContext {
  listRecords: () => Promise<CompetitionRecord[]>
  listNewRecords: (tournamentId: string) => Promise<NewCompetitionRecord[]>
  confirmNewRecord: (tournamentId: string, input: ConfirmRecordInput) => Promise<CompetitionRecord | null>
  removeConfirmedRecord: (id: string) => Promise<boolean>
  listRecordLists: () => Promise<RecordList[]>
  updateRecordList: (id: string, input: RecordListInput) => Promise<RecordList | null>
}
