// The event package: everything that belongs to one competition, as one zip file. It is what the organiser keeps
// (in a folder or repository of their own) and what moves a competition from one computer to another.
//
//   package.json                     what the package is and holds (the manifest)
//   ruleset/JudgingRule.csv …        the definitions of the version of the ruleset the tournament is judged by
//   ruleset/reportDefinitions.json   names, titles and orders of the rankings
//   plan/Tournament.csv              the plan: performances with slot, field, club, category and judges
//   records/<list>.csv               the record lists that apply to the tournament, with the records set in it
//   displays.json                    the public displays and what they show per judging rule
//   results/raw-points.json          what the judges entered
//   results/category-ranks.json|csv  the rankings per category, results/combination-ranks.json the overall ones
//   sound/…                          tracks, music of the teams and jingles (only when asked for)
//
// A package holds names of persons: it belongs to the organiser and not into a public repository.
import { promises as fs } from 'fs'
import { omit } from 'lodash'
import { IApplicationContext } from '../../applicationContext'
import { findRawPoints } from '../judging/repository'
import { toCsv } from '../lib/csv'
import { DEFINITION_FILES } from '../lib/db-tools/update-db'
import { createZip } from '../lib/zip'
import { findLiveDisplays, findLiveScreens } from '../live/displayRepository'
import { getJingle, listLibrary, listMusic, resolveSound } from '../sound/files'

export const PACKAGE_FORMAT = 'competition-event-package'
export const PACKAGE_FORMAT_VERSION = 1

export interface PackageManifest {
  format: string
  formatVersion: number
  exportedAt: string
  tournament: { tournamentName: string, competition: string | null, tournamentStartTime: string | null, tournamentEndTime: string | null }
  organiser: { organisationName: string, organisationKind: string } | null
  host: { organisationName: string, organisationKind: string } | null
  ruleset: { rulesetName: string, rulesetVersion: string } | null
  // file of each record list in the package
  recordLists: { file: string, recordListName: string, recordLabel: string, records: number }[]
  // file of the music of a performance in the package
  music: { performanceName: string, file: string }[]
  contents: { performances: number, rawPoints: number, categoriesWithRanks: number, soundFiles: number }
}

// a name that is safe as a part of a path
const pathName = (name: string) => [...name].map(c => (c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? '_' : c)).join('').replace(/_+/g, '_').replace(/^\.+/, '_').trim() || '_'
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : value ? String(value) : null)

export async function exportEventPackage (ctx: IApplicationContext, tournamentId: string, options: { sound?: boolean } = {}): Promise<{ fileName: string, zip: Buffer, manifest: PackageManifest } | null> {
  const tournament = await ctx.tournament.getTournament(tournamentId) as ({ tournamentName: string, competition?: string | null, tournamentStartTime?: unknown, tournamentEndTime?: unknown, organiserId?: string | null, hostId?: string | null, rulesetId?: string | null }) | null
  if (!tournament) return null
  const entries: { name: string, data: Buffer | string }[] = []
  const organisation = async (id: string | null | undefined) => {
    const found = id ? await ctx.people.getOrganisationById(id) : null
    return found ? { organisationName: found.organisationName, organisationKind: found.organisationKind } : null
  }

  // ruleset
  const ruleset = tournament.rulesetId ? (await ctx.judging.listRulesets()).find(r => r.id === tournament.rulesetId) ?? null : null
  if (ruleset) {
    for (const file of DEFINITION_FILES) {
      const exported = await ctx.judging.exportDefinitions(ruleset.id, file)
      if (exported) entries.push({ name: `ruleset/${file}`, data: exported.csv })
    }
  }
  const reportDefinitions = await ctx.judging.getReportDefinitions(ruleset?.id ?? null)
  entries.push({ name: 'ruleset/reportDefinitions.json', data: JSON.stringify(reportDefinitions, null, 2) })

  // plan
  const plan = await ctx.tournament.getManagedPlan(tournamentId)
  const planCsv = await ctx.tournament.exportPlanCsv(tournamentId)
  if (planCsv) entries.push({ name: 'plan/Tournament.csv', data: planCsv.csv })

  // records: the lists that apply to the tournament (see RecordService.listNewRecords)
  const lists = (await ctx.records.listRecordLists()).filter(l => !tournament.organiserId || !l.organiserId || l.organiserId === tournament.organiserId)
  const records = await ctx.records.listRecords()
  const recordLists: PackageManifest['recordLists'] = []
  const usedNames = new Set<string>()
  // only the records of categories the ruleset of the tournament has: a list that belongs to nobody also holds
  // records of other rulesets
  const categoryNames = new Set(((await ctx.judging.listCategories(ruleset?.id ?? null)) ?? []).map(c => c.categoryName))
  for (const list of lists) {
    const ofList = records.filter(r => r.recordListId === list.id && r.categoryName !== undefined && categoryNames.has(r.categoryName))
    if (!ofList.length) continue
    let file = `records/${pathName(list.recordListName)}.csv`
    for (let n = 2; usedNames.has(file); n++) file = `records/${pathName(list.recordListName)} ${n}.csv`
    usedNames.add(file)
    entries.push({
      name: file,
      data: toCsv(
        ['id', 'categoryName', 'recordName', 'recordGroup', 'recordCondition', 'recordValue', 'recordUnit', 'teamName', 'clubName', 'athletes', 'eventName'],
        ofList.map(r => [r.id, r.categoryName, r.recordName, r.recordGroup, r.recordCondition, r.recordValue, r.recordUnit, r.teamName, r.clubName, r.athletes, r.eventName])
      )
    })
    recordLists.push({ file, recordListName: list.recordListName, recordLabel: list.recordLabel, records: ofList.length })
  }

  // public displays; the screens are told by the name of the judging rule, ids differ from computer to computer
  const screens: { [judgingRuleName: string]: string } = {}
  for (const [judgingRuleId, screen] of Object.entries(await findLiveScreens(tournamentId))) {
    const judgingRule = await ctx.judging.getJudgingRule(judgingRuleId)
    if (judgingRule) screens[judgingRule.judgingRuleName] = screen
  }
  entries.push({ name: 'displays.json', data: JSON.stringify({ displays: await findLiveDisplays(tournamentId), screens }, null, 2) })

  // results
  // with the name of the criteria: its id differs from computer to computer
  const rawPoints = await findRawPoints({ tournamentId })
  const criteriaNames = new Map<string, string | undefined>()
  for (const rawPoint of rawPoints) {
    if (!criteriaNames.has(rawPoint.criteriaId)) criteriaNames.set(rawPoint.criteriaId, (await ctx.judging.getCriteria(rawPoint.criteriaId))?.criteriaName)
  }
  entries.push({ name: 'results/raw-points.json', data: JSON.stringify(rawPoints.map(rawPoint => ({ ...omit(rawPoint, 'id'), criteriaName: criteriaNames.get(rawPoint.criteriaId) ?? null })), null, 2) })
  const categoryRanks = (await ctx.calculation.getAllCategoryRanksDetailed(tournamentId)) ?? {}
  const ranked = Object.entries(categoryRanks as { [categoryName: string]: { [key: string]: unknown }[] }).filter(([, rows]) => Array.isArray(rows) && rows.length)
  entries.push({ name: 'results/category-ranks.json', data: JSON.stringify(Object.fromEntries(ranked), null, 2) })
  entries.push({
    name: 'results/category-ranks.csv',
    data: toCsv(
      ['categoryName', 'categoryRank', 'performerNumber', 'performerName', 'clubName', 'categoryPoint'],
      ranked.flatMap(([categoryName, rows]) => rows.map(r => [categoryName, r.categoryRank, r.performerNumber, r.performerName, r.clubName, r.categoryPoint]))
    )
  })
  entries.push({ name: 'results/combination-ranks.json', data: JSON.stringify((await ctx.calculation.getAllCombinationRanks(tournamentId)) ?? {}, null, 2) })

  // sound: the tracks of the categories of the plan, the music of the teams, the jingles
  const music: PackageManifest['music'] = []
  let soundFiles = 0
  if (options.sound) {
    const add = async (relativePath: string, name: string) => {
      const file = resolveSound(relativePath)
      if (!file || entries.some(e => e.name === name)) return false
      try {
        entries.push({ name, data: await fs.readFile(file) })
        soundFiles++
        return true
      } catch {
        // a file that is named but not there is left out
        return false
      }
    }
    const byId = new Map((plan?.performances ?? []).map(p => [p.performanceId, p]))
    for (const [performanceId, relativePath] of Object.entries(await listMusic(tournamentId))) {
      const performance = byId.get(performanceId)
      if (!performance) continue
      const original = (relativePath.split('/').pop() ?? '').replace(/^[^_]*__/, '')
      const name = `sound/music/${pathName(performance.performanceName)}/${pathName(original)}`
      if (await add(relativePath, name)) music.push({ performanceName: performance.performanceName, file: name })
    }
    for (const categoryId of await ctx.tournament.listTournamentCategories(tournamentId)) {
      const soundFile = ((await ctx.judging.getCategory(categoryId)) as { soundFile?: string | null } | null)?.soundFile
      if (soundFile) await add(soundFile, `sound/tracks/${soundFile.split('/').map(pathName).join('/')}`)
    }
    const jingles = [...(await listLibrary()).jingles.map(j => j.file), await getJingle()].filter((f): f is string => !!f)
    for (const relativePath of jingles) await add(relativePath, `sound/${relativePath.split('/').map(pathName).join('/')}`)
  }

  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    tournament: { tournamentName: tournament.tournamentName, competition: tournament.competition ?? null, tournamentStartTime: iso(tournament.tournamentStartTime), tournamentEndTime: iso(tournament.tournamentEndTime) },
    organiser: await organisation(tournament.organiserId),
    host: await organisation(tournament.hostId),
    ruleset: ruleset ? { rulesetName: ruleset.rulesetName, rulesetVersion: ruleset.rulesetVersion } : null,
    recordLists,
    music,
    contents: { performances: plan?.performances.length ?? 0, rawPoints: rawPoints.length, categoriesWithRanks: ranked.length, soundFiles }
  }
  entries.unshift({ name: 'package.json', data: JSON.stringify(manifest, null, 2) })
  return { fileName: `${pathName(tournament.tournamentName)}.competition.zip`, zip: createZip(entries), manifest }
}
