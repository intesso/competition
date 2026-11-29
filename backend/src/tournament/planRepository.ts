/* eslint-disable camelcase */
// Reading and changing the plan of a tournament in the database. A change is one transaction: it is applied
// completely or not at all.
import { Queryable } from '@databases/pg'
import { v4 as uuidv4 } from 'uuid'
import { Category, db, Location, Organisation, Performance, Performer, Slot, sql } from '../lib/db/database'
import { PerformanceJudge } from './interfaces'
import { PlannedPerformance, StoredPerformance } from './plan'
import { findTournamentPlan } from './repository'

// a row of the stored plan; a tournament without performances is one row without a performance
interface PlanRow {
  performanceId: string | null
  performanceName: string
  slotNumber: number | string
  locationName: string | null
  categoryName: string | null
  performerName: string | null
  performerNumber: number | string | null
  clubName: string | null
  judges: PerformanceJudge[] | null
}

export async function findStoredPlan (tournamentId: string): Promise<StoredPerformance[]> {
  const judged = new Set(((await db.query(sql`
    SELECT DISTINCT "performanceId" FROM "RawPoint" WHERE "tournamentId" = ${tournamentId}
  `)) as { performanceId: string }[]).map(r => r.performanceId))
  const rows = (await findTournamentPlan(tournamentId)) as unknown as PlanRow[]
  return rows.filter(r => r.performanceId).map(r => ({
    performanceId: r.performanceId as string,
    judged: judged.has(r.performanceId as string),
    performanceName: r.performanceName,
    slotNumber: Number(r.slotNumber),
    locationName: r.locationName ?? '',
    categoryName: r.categoryName ?? '',
    performerName: r.performerName ?? '',
    performerNumber: r.performerNumber === null || r.performerNumber === undefined || r.performerNumber === '' ? null : Number(r.performerNumber),
    clubName: r.clubName ?? '',
    judges: r.judges ?? []
  }))
}

// performances that hold a record that was confirmed in the tournament (they cannot be removed)
export async function findPerformancesWithRecords (performanceIds: string[]): Promise<string[]> {
  if (!performanceIds.length) return []
  const rows = (await db.query(sql`
    SELECT DISTINCT "performanceId" FROM "CompetitionRecord" WHERE "performanceId" = ANY(${performanceIds}::uuid[])
  `)) as { performanceId: string }[]
  return rows.map(r => r.performanceId)
}

export interface PlanChangeSet {
  tournamentId: string
  // the ruleset the tournament is judged by: its categories are the ones of the plan (null: a database without rulesets)
  rulesetId: string | null
  // stored performances that get another name (only performances without judgements)
  rename: { performanceId: string, performanceName: string }[]
  // performances to store: new ones are inserted, the ones that exist (by their name) are updated
  save: PlannedPerformance[]
  // stored performances that keep their place but lose their judgements (another category)
  resetJudgements: string[]
  // stored performances to remove, with their judgements
  remove: string[]
}

// outer: the transaction this change is a step of; without one it is a transaction of its own
export async function applyPlanChanges (changes: PlanChangeSet, outer?: Queryable): Promise<void> {
  const { tournamentId, rulesetId } = changes
  const run = async (tx: Queryable) => {
    const now = new Date()
    const deleteJudgements = async (performanceId: string) => {
      await tx.query(sql`DELETE FROM "CategoryRank" WHERE "categoryPointId" IN (SELECT id FROM "CategoryPoint" WHERE "performanceId" = ${performanceId})`)
      await tx.query(sql`DELETE FROM "CategoryPoint" WHERE "performanceId" = ${performanceId}`)
      await tx.query(sql`DELETE FROM "RawPoint" WHERE "performanceId" = ${performanceId}`)
    }
    for (const performanceId of changes.remove) {
      await deleteJudgements(performanceId)
      await Performance(tx).delete({ id: performanceId, tournamentId })
    }
    for (const performanceId of changes.resetJudgements) await deleteJudgements(performanceId)
    for (const r of changes.rename) {
      await Performance(tx).update({ id: r.performanceId, tournamentId }, { performanceName: r.performanceName, updatedAt: now })
    }

    for (const p of changes.save) {
      if (!(await Slot(tx).findOne({ tournamentId, slotNumber: p.slotNumber }))) {
        await Slot(tx).insert({ tournamentId, slotNumber: p.slotNumber, createdAt: now })
      }
      const location = (await Location(tx).findOne({ tournamentId, locationName: p.locationName })) ??
        (await Location(tx).insert({ id: uuidv4(), tournamentId, locationName: p.locationName, createdAt: now }))[0]
      const club = (await Organisation(tx).findOne({ organisationName: p.clubName })) ??
        (await Organisation(tx).insert({ id: uuidv4(), organisationName: p.clubName, organisationKind: 'club', createdAt: now }))[0]
      let performer = await Performer(tx).findOne({ tournamentId, performerName: p.performerName })
      if (!performer) {
        performer = (await Performer(tx).insert({ id: uuidv4(), tournamentId, performerName: p.performerName, performerNumber: p.performerNumber, tournamentAthletes: [], createdAt: now }))[0]
      } else if (p.performerNumber !== null && performer.performerNumber !== p.performerNumber) {
        performer = (await Performer(tx).update({ id: performer.id }, { performerNumber: p.performerNumber, updatedAt: now }))[0]
      }
      const categories = await Category(tx).find({ categoryName: p.categoryName }).all()
      const category = rulesetId ? categories.find(c => c.rulesetId === rulesetId) : categories[0]
      if (!category) throw new Error(`no category found with name: ${p.categoryName}`)

      const values = { categoryId: category.id, clubId: club.id, slotNumber: p.slotNumber, locationId: location.id, performerId: performer.id, judges: p.judges }
      const found = await Performance(tx).findOne({ tournamentId, performanceName: p.performanceName })
      if (found) {
        await Performance(tx).update({ id: found.id }, { ...values, updatedAt: now })
      } else {
        await Performance(tx).insert({ id: uuidv4(), tournamentId, performanceName: p.performanceName, ...values, createdAt: now })
      }
    }
  }
  if (outer) await run(outer)
  else await db.tx(run)
}
