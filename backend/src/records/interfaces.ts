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
  key: string // `${performanceId}|${recordGroup}`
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
}

export interface IRecordContext {
  listRecords: () => Promise<CompetitionRecord[]>
  listNewRecords: (tournamentId: string) => Promise<NewCompetitionRecord[]>
  confirmNewRecord: (tournamentId: string, input: ConfirmRecordInput) => Promise<CompetitionRecord | null>
  removeConfirmedRecord: (id: string) => Promise<boolean>
}
