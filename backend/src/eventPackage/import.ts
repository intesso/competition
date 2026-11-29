/* eslint-disable camelcase */
// Reading an event package (see export.ts) in one step: the ruleset with its report definitions, the organiser
// and the host, the tournament with its plan, the record lists, the displays and, when asked for, the raw points
// and the sound files.
//
// Everything in the database is one transaction: a package is applied completely or not at all. The preview is the
// same import, rolled back, so it tells exactly what applying does. Sound files and the displays follow after the
// transaction; what goes wrong there is a warning.
import { Queryable } from '@databases/pg'
import { promises as fs } from 'fs'
import { dirname } from 'path'
import { v4 as uuidv4 } from 'uuid'
import { IApplicationContext } from '../../applicationContext'
import { applyDefinitionsInTransaction, DefinitionsPreview, parseDefinitionTexts } from '../judging/definitions'
import { builtInReportDefinitions, compareReportDefinitions, findStoredReportDefinitions, ReportDefinitionsChange, storeReportDefinitions, validateReportDefinitions } from '../judging/reportDefinitions'
import { RulesetTestResult, summariseTestRun } from '../judging/rulesetTests'
import { readCsv } from '../lib/db/csv-import'
import { Category, Criteria, db, Organisation, Performance, RawPoint, RecordList, Ruleset, sql, Tournament } from '../lib/db/database'
import { DEFINITION_FILES } from '../lib/db-tools/update-db'
import { readZip } from '../lib/zip'
import { replaceLiveDisplays, replaceLiveScreens } from '../live/displayRepository'
import { LiveDisplayConfig } from '../live/interfaces'
import { isAudioFile, resolveSound } from '../sound/files'
import { TournamentPlan } from '../tournament/interfaces'
import { comparePlan, groupPlanRows, PlannedPerformance, PlanPreview } from '../tournament/plan'
import { applyPlanChanges, findPerformancesWithRecords, findStoredPlan } from '../tournament/planRepository'
import { PACKAGE_FORMAT, PACKAGE_FORMAT_VERSION, PackageManifest } from './export'

export interface PackageImportOptions {
  // false: only tell what the package would change
  apply: boolean
  // judgements of performances that are removed or get another category may be deleted
  confirmJudgements?: boolean
  // take the raw points of the package along (only into a tournament that has none)
  restoreRawPoints?: boolean
  // write the sound files of the package into the sounds folder
  restoreSound?: boolean
}

export interface PackageImportPreview {
  // why the package cannot be applied; empty: it can
  errors: string[]
  // what was left out or went wrong after the database was changed
  warnings: string[]
  manifest: PackageManifest | null
  tournament: { tournamentName: string, exists: boolean } | null
  ruleset: { rulesetName: string, rulesetVersion: string, exists: boolean } | null
  definitions: DefinitionsPreview | null
  reportDefinitions: ReportDefinitionsChange[]
  // the tests of the package, run with the definitions as they are after the import
  tests: { errors: string[], results: RulesetTestResult[], passed: number, failed: number, unchecked: number } | null
  plan: PlanPreview | null
  records: { recordListName: string, exists: boolean, added: number, changed: number, unchanged: number }[]
  displays: { displays: number, screens: number }
  rawPoints: { inPackage: number, restored: number }
  sound: { inPackage: number, restored: number }
}

export interface PackageImportResult {
  applied: boolean
  // not applied because judgements would be deleted and that was not confirmed
  needsConfirmation: boolean
  preview: PackageImportPreview
}

class Rollback extends Error {}
class Stop extends Error {}

const emptyPreview = (): PackageImportPreview => ({
  errors: [], warnings: [], manifest: null, tournament: null, ruleset: null, definitions: null, reportDefinitions: [], tests: null, plan: null, records: [], displays: { displays: 0, screens: 0 }, rawPoints: { inPackage: 0, restored: 0 }, sound: { inPackage: 0, restored: 0 }
})

type Row = { [column: string]: string }
const blank = (value: string | undefined) => (value === undefined || value.trim() === '' ? null : value.trim())

async function organisation (tx: Queryable, input: { organisationName: string, organisationKind: string } | null): Promise<string | null> {
  if (!input?.organisationName) return null
  const found = await Organisation(tx).findOne({ organisationName: input.organisationName })
  if (found) return found.id
  const kind = ['club', 'federation', 'other'].includes(input.organisationKind) ? input.organisationKind : 'other'
  return (await Organisation(tx).insert({ id: uuidv4(), organisationName: input.organisationName, organisationKind: kind, createdAt: new Date() }))[0].id
}

export async function importEventPackage (ctx: IApplicationContext, zip: Buffer, options: PackageImportOptions): Promise<PackageImportResult> {
  const preview = emptyPreview()
  const fail = (message: string): PackageImportResult => {
    preview.errors.push(message)
    return { applied: false, needsConfirmation: false, preview }
  }

  let files: Map<string, Buffer>
  try {
    files = new Map(readZip(zip).map(e => [e.name, e.data]))
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
  const text = (name: string) => files.get(name)?.toString('utf8').replace(/^\uFEFF/, '')
  let manifest: PackageManifest
  try {
    manifest = JSON.parse(text('package.json') ?? '')
  } catch (error) {
    return fail('the zip file is not an event package: package.json is missing or not JSON')
  }
  if (manifest?.format !== PACKAGE_FORMAT) return fail('the zip file is not an event package')
  if (manifest.formatVersion !== PACKAGE_FORMAT_VERSION) return fail(`the package has format version ${manifest.formatVersion}, this program reads version ${PACKAGE_FORMAT_VERSION}`)
  if (!manifest.tournament?.tournamentName) return fail('the package names no tournament')
  if (!manifest.ruleset?.rulesetName || !manifest.ruleset?.rulesetVersion) return fail('the package names no ruleset')
  preview.manifest = manifest

  const soundNames = [...files.keys()].filter(name => name.startsWith('sound/') && isAudioFile(name))
  preview.sound.inPackage = soundNames.length
  let rawPointsOfPackage: { [key: string]: unknown }[] = []
  try {
    rawPointsOfPackage = JSON.parse(text('results/raw-points.json') ?? '[]')
    if (!Array.isArray(rawPointsOfPackage)) rawPointsOfPackage = []
  } catch (error) {
    preview.warnings.push('results/raw-points.json is not JSON and is left out')
  }
  preview.rawPoints.inPackage = rawPointsOfPackage.length

  let applied = false
  let needsConfirmation = false
  let tournamentId = ''
  let screens: { [judgingRuleId: string]: string } = {}
  let displays: LiveDisplayConfig[] | null = null
  const music: { performanceId: string, file: string, name: string }[] = []
  try {
    await db.tx(async (tx) => {
      const now = new Date()
      const stopOnErrors = () => {
        if (preview.errors.length) throw new Stop()
      }
      const organiserId = await organisation(tx, manifest.organiser)
      const hostId = await organisation(tx, manifest.host)

      // ---------- ruleset ----------
      let ruleset = await Ruleset(tx).findOne({ rulesetName: manifest.ruleset?.rulesetName, rulesetVersion: manifest.ruleset?.rulesetVersion })
      preview.ruleset = { rulesetName: manifest.ruleset?.rulesetName ?? '', rulesetVersion: manifest.ruleset?.rulesetVersion ?? '', exists: !!ruleset }
      if (!ruleset) {
        // the current ruleset stays the current one; only the first ruleset of a database becomes it
        const first = (await Ruleset(tx).find().all()).length === 0
        ruleset = (await Ruleset(tx).insert({ id: uuidv4(), rulesetName: preview.ruleset.rulesetName, rulesetVersion: preview.ruleset.rulesetVersion, organiserId, current: first, createdAt: now }))[0]
      }
      const parsed = parseDefinitionTexts(DEFINITION_FILES.map(file => text(`ruleset/${file}`)).filter((t): t is string => t !== undefined))
      preview.errors.push(...parsed.errors)
      stopOnErrors()
      preview.definitions = { files: Object.keys(parsed.files) as DefinitionsPreview['files'], errors: [], added: [], changed: [], notInFiles: [], unchanged: 0 }
      try {
        await applyDefinitionsInTransaction(tx, ruleset, parsed.files, preview.definitions)
      } catch (error) {
        preview.errors.push(error instanceof Error ? error.message : String(error))
        throw new Stop()
      }

      // ---------- report definitions ----------
      const reportText = text('ruleset/reportDefinitions.json')
      if (reportText !== undefined) {
        let report: unknown
        try {
          report = JSON.parse(reportText)
        } catch (error) {
          preview.errors.push('ruleset/reportDefinitions.json is not JSON')
        }
        const { definitions, errors } = validateReportDefinitions(report)
        if (definitions) {
          const stored = await findStoredReportDefinitions(ruleset.id, tx)
          preview.reportDefinitions = compareReportDefinitions(stored ?? builtInReportDefinitions(), definitions)
          // stored when they differ from what is used; a ruleset that uses the ones of the program keeps doing so
          if (preview.reportDefinitions.length) await storeReportDefinitions(ruleset.id, definitions, tx)
        } else if (report !== undefined) {
          preview.errors.push(...errors.map(e => `ruleset/reportDefinitions.json: ${e}`))
        }
        stopOnErrors()
      }

      // ---------- tests of the package, against the definitions as they are now ----------
      const categories = await Category(tx).find({ rulesetId: ruleset.id }).all()
      const testFiles = [...files.keys()].filter(name => name.startsWith('tests/') && /\.(csv|json)$/i.test(name)).sort()
      if (testFiles.length) {
        const judgingRuleIds = new Set(categories.map(c => c.judgingRuleId))
        const criteria = (await Criteria(tx).find().all()).filter(c => judgingRuleIds.has(c.judgingRuleId))
        preview.tests = { errors: [], results: [], passed: 0, failed: 0, unchecked: 0 }
        for (const name of testFiles) {
          const run = summariseTestRun({ categories, criteria }, text(name) ?? '')
          preview.tests.errors.push(...run.errors.map(e => `${name}: ${e}`))
          preview.tests.results.push(...run.results)
          preview.tests.passed += run.passed
          preview.tests.failed += run.failed
          preview.tests.unchecked += run.unchecked
        }
      }

      // ---------- tournament ----------
      let tournament = await Tournament(tx).findOne({ tournamentName: manifest.tournament.tournamentName })
      preview.tournament = { tournamentName: manifest.tournament.tournamentName, exists: !!tournament }
      const date = (value: string | null) => (value && !Number.isNaN(Date.parse(value)) ? new Date(value) : now)
      if (!tournament) {
        tournament = (await Tournament(tx).insert({
          id: uuidv4(),
          tournamentName: manifest.tournament.tournamentName,
          competition: manifest.tournament.competition,
          tournamentStartTime: date(manifest.tournament.tournamentStartTime),
          tournamentEndTime: date(manifest.tournament.tournamentEndTime),
          organiserId,
          hostId,
          rulesetId: ruleset.id,
          createdAt: now
        }))[0]
      } else {
        if (tournament.rulesetId && tournament.rulesetId !== ruleset.id) {
          preview.errors.push(`the tournament "${tournament.tournamentName}" exists and is judged by another ruleset than "${preview.ruleset.rulesetName}" version "${preview.ruleset.rulesetVersion}"`)
          throw new Stop()
        }
        tournament = (await Tournament(tx).update({ id: tournament.id }, { organiserId: organiserId ?? tournament.organiserId, hostId: hostId ?? tournament.hostId, rulesetId: ruleset.id, updatedAt: now }))[0]
      }
      tournamentId = tournament.id

      // ---------- plan ----------
      const planText = text('plan/Tournament.csv')
      let planned: PlannedPerformance[] = []
      if (planText !== undefined) {
        let rows: Partial<TournamentPlan>[] = []
        const errors: string[] = []
        try {
          rows = readCsv<Partial<TournamentPlan>[]>(planText)
        } catch (error) {
          errors.push(`plan/Tournament.csv is not a csv file: ${error instanceof Error ? error.message : error}`)
        }
        const grouped = groupPlanRows(rows)
        planned = grouped.performances
        const stored = preview.tournament.exists ? await findStoredPlan(tournament.id) : []
        preview.plan = comparePlan(stored, planned, { categories: new Set(categories.map(c => c.categoryName)), removeMissing: true, errors: [...errors, ...grouped.errors] })
        const withRecords = await findPerformancesWithRecords(preview.plan.removed.map(p => p.performanceId))
        for (const p of preview.plan.removed.filter(r => withRecords.includes(r.performanceId))) {
          preview.plan.errors.push(`"${p.performanceName}" holds a confirmed record: remove the record before the performance`)
        }
        preview.errors.push(...preview.plan.errors.map(e => `plan: ${e}`))
        stopOnErrors()
        if (preview.plan.losingJudgements.length && !options.confirmJudgements) {
          needsConfirmation = true
          if (options.apply) throw new Stop()
        }
        const byName = new Map(planned.map(p => [p.performanceName, p]))
        await applyPlanChanges({
          tournamentId: tournament.id,
          rulesetId: ruleset.id,
          rename: [],
          save: [...preview.plan.added, ...preview.plan.changed.map(c => byName.get(c.performanceName) as PlannedPerformance)],
          resetJudgements: preview.plan.changed.filter(c => c.losesJudgements).map(c => c.performanceId),
          remove: preview.plan.removed.map(p => p.performanceId)
        }, tx)
      }

      // ---------- record lists ----------
      const categoryIdByName = new Map(categories.map(c => [c.categoryName, c.id]))
      for (const list of manifest.recordLists ?? []) {
        const csv = text(list.file)
        if (csv === undefined) {
          preview.warnings.push(`${list.file} is named in the package but not in it`)
          continue
        }
        let recordList = await RecordList(tx).findOne({ recordListName: list.recordListName })
        const summary = { recordListName: list.recordListName, exists: !!recordList, added: 0, changed: 0, unchanged: 0 }
        recordList = recordList
          ? (await RecordList(tx).update({ id: recordList.id }, { recordLabel: list.recordLabel || recordList.recordLabel, updatedAt: now }))[0]
          : (await RecordList(tx).insert({ id: uuidv4(), recordListName: list.recordListName, recordLabel: list.recordLabel || 'Rekord', organiserId, createdAt: now }))[0]
        const unknown = new Set<string>()
        for (const row of readCsv<Row[]>(csv)) {
          const categoryId = categoryIdByName.get(row.categoryName)
          if (!categoryId) {
            // a record of a category the ruleset does not have cannot be compared with anything here
            unknown.add(row.categoryName)
            continue
          }
          const values = {
            categoryId, recordName: row.recordName, recordGroup: row.recordGroup, recordCondition: blank(row.recordCondition), recordValue: parseFloat(row.recordValue), recordUnit: row.recordUnit, teamName: blank(row.teamName), clubName: blank(row.clubName), athletes: blank(row.athletes), eventName: row.eventName, recordListId: recordList.id
          }
          if (!row.id || !Number.isFinite(values.recordValue)) {
            preview.errors.push(`${list.file}: a record without id or with a value that is not a number (${row.recordName} ${row.recordGroup})`)
            continue
          }
          const [existing] = (await tx.query(sql`SELECT * FROM "CompetitionRecord" WHERE id = ${row.id}`)) as { [column: string]: unknown }[]
          if (!existing) {
            await tx.query(sql`
              INSERT INTO "CompetitionRecord" (id, "categoryId", "recordName", "recordGroup", "recordCondition", "recordValue", "recordUnit", "teamName", "clubName", "athletes", "eventName", "recordListId", "createdAt")
              VALUES (${row.id}, ${values.categoryId}, ${values.recordName}, ${values.recordGroup}, ${values.recordCondition}, ${values.recordValue}, ${values.recordUnit}, ${values.teamName}, ${values.clubName}, ${values.athletes}, ${values.eventName}, ${values.recordListId}, ${now})
            `)
            summary.added++
          } else if (Object.entries(values).some(([field, value]) => String(existing[field] ?? '') !== String(value ?? ''))) {
            await tx.query(sql`
              UPDATE "CompetitionRecord" SET "categoryId" = ${values.categoryId}, "recordName" = ${values.recordName}, "recordGroup" = ${values.recordGroup}, "recordCondition" = ${values.recordCondition},
                "recordValue" = ${values.recordValue}, "recordUnit" = ${values.recordUnit}, "teamName" = ${values.teamName}, "clubName" = ${values.clubName}, "athletes" = ${values.athletes},
                "eventName" = ${values.eventName}, "recordListId" = ${values.recordListId}, "updatedAt" = ${now}
              WHERE id = ${row.id}
            `)
            summary.changed++
          } else {
            summary.unchanged++
          }
        }
        if (unknown.size) preview.warnings.push(`${list.file}: records of ${unknown.size} categories the ruleset does not have are left out (e.g. ${[...unknown][0]})`)
        preview.records.push(summary)
      }
      stopOnErrors()

      // ---------- displays (written after the transaction) ----------
      const displaysText = text('displays.json')
      if (displaysText !== undefined) {
        try {
          const parsedDisplays = JSON.parse(displaysText) as { displays?: LiveDisplayConfig[], screens?: { [judgingRuleName: string]: string } }
          displays = Array.isArray(parsedDisplays.displays) ? parsedDisplays.displays : []
          const judgingRules = (await tx.query(sql`SELECT id, "judgingRuleName" FROM "JudgingRule" WHERE "rulesetId" = ${ruleset.id}`)) as { id: string, judgingRuleName: string }[]
          for (const [judgingRuleName, screen] of Object.entries(parsedDisplays.screens ?? {})) {
            const judgingRule = judgingRules.find(j => j.judgingRuleName === judgingRuleName)
            if (judgingRule) screens[judgingRule.id] = String(screen)
            else preview.warnings.push(`displays.json: the judging rule "${judgingRuleName}" does not exist in the ruleset`)
          }
          preview.displays = { displays: displays.length, screens: Object.keys(screens).length }
        } catch (error) {
          preview.warnings.push('displays.json is not JSON and is left out')
          displays = null
          screens = {}
        }
      }

      // ---------- raw points ----------
      const performances = await Performance(tx).find({ tournamentId: tournament.id }).all()
      const performanceByName = new Map(performances.map(p => [p.performanceName, p]))
      if (options.restoreRawPoints && rawPointsOfPackage.length) {
        const [{ count }] = (await tx.query(sql`SELECT count(*)::int AS count FROM "RawPoint" WHERE "tournamentId" = ${tournament.id}`)) as { count: number }[]
        if (count > 0) {
          preview.warnings.push(`the tournament has ${count} raw points already: the raw points of the package are left out`)
        } else {
          const criteriaOfRule = await Criteria(tx).find().all()
          const judgingRuleOfCategory = new Map(categories.map(c => [c.id, c.judgingRuleId]))
          let skipped = 0
          for (const raw of rawPointsOfPackage as { performanceName?: string, criteriaName?: string, judgeId?: string, judgeName?: string, subCriteriaPoints?: unknown, judge?: unknown, timestamp?: string }[]) {
            const performance = performanceByName.get(String(raw.performanceName ?? ''))
            const criteria = performance && criteriaOfRule.find(c => c.judgingRuleId === judgingRuleOfCategory.get(performance.categoryId) && c.criteriaName === raw.criteriaName)
            if (!performance || !criteria || !raw.judgeId) {
              skipped++
              continue
            }
            await RawPoint(tx).insert({
              id: uuidv4(),
              tournamentId: tournament.id,
              tournamentName: tournament.tournamentName,
              performanceId: performance.id,
              performanceName: performance.performanceName,
              criteriaId: criteria.id,
              subCriteriaPoints: raw.subCriteriaPoints ?? null,
              judgeId: raw.judgeId,
              judgeName: raw.judgeName ?? raw.judgeId,
              judge: raw.judge ?? null,
              timestamp: raw.timestamp && !Number.isNaN(Date.parse(raw.timestamp)) ? new Date(raw.timestamp) : null,
              createdAt: now
            })
            preview.rawPoints.restored++
          }
          if (skipped) preview.warnings.push(`${skipped} raw points of the package belong to a performance or criteria that does not exist and are left out`)
        }
      }

      // ---------- sound (written after the transaction) ----------
      if (options.restoreSound) {
        for (const entry of manifest.music ?? []) {
          const performance = performanceByName.get(entry.performanceName)
          if (performance && files.has(entry.file)) music.push({ performanceId: performance.id, file: entry.file, name: entry.file.split('/').pop() ?? 'music' })
        }
      }

      if (needsConfirmation) throw new Stop()
      if (!options.apply) throw new Rollback()
      applied = true
    })
  } catch (error) {
    if (!(error instanceof Rollback) && !(error instanceof Stop)) preview.errors.push(error instanceof Error ? error.message : String(error))
  }
  if (!applied) {
    // nothing was restored: the numbers tell what would be
    return { applied: false, needsConfirmation: needsConfirmation && !preview.errors.length, preview }
  }

  // ---------- after the transaction ----------
  ctx.judging.resetDefinitions()
  ctx.live.resetDefinitions()
  try {
    if (displays) await replaceLiveDisplays(tournamentId, displays)
    if (displays) await replaceLiveScreens(tournamentId, screens)
  } catch (error) {
    preview.warnings.push(`the displays could not be stored: ${error instanceof Error ? error.message : error}`)
  }
  if (options.restoreSound) {
    const write = async (relativePath: string, data: Buffer) => {
      const target = resolveSound(relativePath)
      if (!target) throw new Error('not a path below the sounds folder')
      await fs.mkdir(dirname(target), { recursive: true })
      await fs.writeFile(target, data)
      preview.sound.restored++
    }
    for (const name of soundNames) {
      try {
        const data = files.get(name) as Buffer
        const entry = music.find(m => m.file === name)
        if (entry) await write(`music/${tournamentId}/${entry.performanceId}__${entry.name}`, data)
        else if (name.startsWith('sound/tracks/')) await write(name.slice('sound/tracks/'.length), data)
        else if (name.startsWith('sound/jingle/')) await write(name.slice('sound/'.length), data)
        // music of a performance that is not in the plan is left out
      } catch (error) {
        preview.warnings.push(`${name} could not be written: ${error instanceof Error ? error.message : error}`)
      }
    }
  }
  if (preview.rawPoints.restored) {
    try {
      await ctx.calculation.calculateAllPoints(tournamentId)
      await ctx.calculation.calculateAllCategoryRanks(tournamentId)
      await ctx.calculation.calculateAllCombinationRanks(tournamentId)
    } catch (error) {
      preview.warnings.push(`the results could not be calculated: ${error instanceof Error ? error.message : error}`)
    }
  }
  ctx.live.invalidate(tournamentId)
  return { applied: true, needsConfirmation: false, preview }
}
