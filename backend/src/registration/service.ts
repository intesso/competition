// The registrations of the clubs in the scoring system: reading the file of the portal for a tournament, mapping
// what the teams show to the categories of the ruleset, numbering the teams, and handing the starts to the plan.
//
//   portal -> registration.zip -> /admin/registration -> starts -> plan to fill in -> /admin/plan -> queue
//
// The registration is stored as it came (table "Registration") with the mapping and the start numbers; teams and
// starts follow from it every time they are asked for. Nothing here changes the plan: a start becomes a performance
// when the plan gives it a slot and a field.
import { promises as fs } from 'fs'
import { dirname, extname } from 'path'
import { Readable } from 'stream'
import { IGetApplicationContext } from '../../applicationContext'
import { checkEventDefinition, REGISTRATION_FORMAT, REGISTRATION_FORMAT_VERSION, RegistrationFile } from '../../build/registration'
import { toCsv } from '../lib/csv'
import { db, sql } from '../lib/db/database'
import { readZip } from '../lib/zip'
import { isAudioFile, listMusic, resolveSound, saveMusic } from '../sound/files'
import { findStoredPlan } from '../tournament/planRepository'
import { planToCsv, PlannedPerformance } from '../tournament/plan'
import { IRegistrationContext, JudgingBlock, JudgingInput, JudgingResult, JudgingState, RegistrationPreview, RegistrationState, ScheduleInput, ScheduleResult, ScheduleState } from './interfaces'
import { checkJudging, defaultPanel, JudgeInfo, JudgingSettings, PanelSeat, StartToJudge, suggestJudges } from './judges'
import { checkSettings, defaultBlocks, fitBlocks, proposeSchedule, ScheduleBlock, ScheduleSettings } from './schedule'
import { assignNumbers, CategoryInfo, checkMapping, compareWithPlan, completeMapping, GroupMapping, groupsOf, planTemplateCsv, RegistrationMapping, startsOf, teamsOf } from './starts'

// the music of the registrations of a tournament, below the sounds folder
const musicFolder = (tournamentId: string) => `registration/${tournamentId}`

interface Stored { file: RegistrationFile, mapping: RegistrationMapping, importedAt: Date }

interface ReadFile { file: RegistrationFile | null, music: Map<string, Buffer> | null, errors: string[] }

const teamLabel = (teamName: string, clubName: string) => `${teamName} (${clubName})`

// What is in an upload: the registration and, from a zip file, the music. Checked as far as the rest relies on it.
function readUpload (body: Buffer): ReadFile {
  const errors: string[] = []
  let text = ''
  let music: Map<string, Buffer> | null = null
  if (body.length > 1 && body[0] === 0x50 && body[1] === 0x4B) {
    let entries
    try {
      entries = readZip(body, { maxBytes: 2 * 1024 * 1024 * 1024 })
    } catch (error) {
      return { file: null, music: null, errors: [`the zip file cannot be read: ${error instanceof Error ? error.message : error}`] }
    }
    const json = entries.find(e => e.name === 'registration.json')
    if (!json) return { file: null, music: null, errors: ['registration.json is missing in the zip file (an event package is read under /admin/package)'] }
    text = json.data.toString('utf8')
    music = new Map(entries.filter(e => e.name.startsWith('music/') && isAudioFile(e.name)).map(e => [e.name.slice('music/'.length), e.data]))
  } else {
    text = body.toString('utf8')
  }
  let file: RegistrationFile
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    return { file: null, music, errors: ['the file is neither a zip file nor JSON'] }
  }
  if (file?.format !== REGISTRATION_FORMAT) return { file: null, music, errors: ['the file is not a registration of the portal'] }
  if (file.formatVersion !== REGISTRATION_FORMAT_VERSION) return { file: null, music, errors: [`the registration has format version ${file.formatVersion}, this program reads version ${REGISTRATION_FORMAT_VERSION}`] }
  errors.push(...checkEventDefinition(file.event?.definition).map(p => `definition of the competition: ${p}`))
  if (!file.event?.eventName || !/^\d{4}-\d{2}-\d{2}$/.test(String(file.event?.eventDate))) errors.push('the name or the date of the competition is missing')
  if (!Array.isArray(file.clubs)) errors.push('the clubs are missing')
  if (errors.length) return { file: null, music, errors }

  const teamIds = new Set<string>()
  for (const club of file.clubs) {
    const where = `club ${club?.clubName ?? '?'}`
    if (!club || typeof club.clubName !== 'string' || !club.clubName.trim() || !Array.isArray(club.persons) || !Array.isArray(club.teams) || !Array.isArray(club.judges)) {
      errors.push(`${where}: name, persons, teams or judges are missing`)
      continue
    }
    const personIds = new Set(club.persons.map(p => p?.id))
    for (const team of club.teams) {
      const discipline = file.event.definition.disciplines.find(d => d.key === team?.discipline)
      if (!team || typeof team.id !== 'string' || typeof team.teamName !== 'string' || !team.teamName.trim() || !Array.isArray(team.memberIds)) errors.push(`${where}: a team without id, name or members`)
      else if (!discipline) errors.push(`${where}, team ${team.teamName}: the competition has no discipline "${team.discipline}"`)
      else if (discipline.ageClasses !== Boolean(team.ageClass) || (team.ageClass && !file.event.definition.ageClasses.some(c => c.name === team.ageClass))) errors.push(`${where}, team ${team.teamName}: the age class "${team.ageClass ?? ''}" does not fit ${discipline.name}`)
      else if (team.memberIds.some(id => !personIds.has(id))) errors.push(`${where}, team ${team.teamName}: a member is not among the persons of the club`)
      else if (teamIds.has(team.id)) errors.push(`${where}, team ${team.teamName}: the id of the team is used twice`)
      else teamIds.add(team.id)
      if (team && (typeof team.music !== 'object' || team.music === null || Array.isArray(team.music))) team.music = {}
    }
  }
  return { file: errors.length ? null : file, music, errors }
}

export class RegistrationService implements IRegistrationContext {
  getApplicationContext
  constructor (getApplicationContext: IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  private async context (tournamentId: string) {
    const tournament = await this.getApplicationContext().tournament.getTournament(tournamentId)
    if (!tournament) return null
    const categories: CategoryInfo[] = ((await this.getApplicationContext().judging.listCategories(tournament.rulesetId ?? null)) ?? []).map(c => ({ categoryName: c.categoryName, group: c.group }))
    const [row] = await db.query(sql`SELECT "file", "mapping", "importedAt" FROM "Registration" WHERE "tournamentId" = ${tournamentId}`)
    return { tournament, categories, stored: (row ?? null) as Stored | null }
  }

  private async store (tournamentId: string, file: RegistrationFile, mapping: RegistrationMapping, imported: boolean) {
    const now = new Date()
    if (imported) {
      await db.query(sql`
        INSERT INTO "Registration" ("tournamentId", "file", "mapping", "importedAt") VALUES (${tournamentId}, ${JSON.stringify(file)}::jsonb, ${JSON.stringify(mapping)}::jsonb, ${now})
        ON CONFLICT ("tournamentId") DO UPDATE SET "file" = EXCLUDED."file", "mapping" = EXCLUDED."mapping", "importedAt" = EXCLUDED."importedAt", "updatedAt" = ${now}`)
    } else {
      await db.query(sql`UPDATE "Registration" SET "mapping" = ${JSON.stringify(mapping)}::jsonb, "updatedAt" = ${now} WHERE "tournamentId" = ${tournamentId}`)
    }
  }

  private async musicOnDisk (tournamentId: string): Promise<Set<string>> {
    const folder = resolveSound(musicFolder(tournamentId))
    if (!folder) return new Set()
    try {
      return new Set(await fs.readdir(folder))
    } catch (error) {
      return new Set()
    }
  }

  async getState (tournamentId: string): Promise<RegistrationState | null> {
    const context = await this.context(tournamentId)
    if (!context) return null
    const { tournament, categories, stored } = context
    const base = { tournament: { id: tournament.id, tournamentName: tournament.tournamentName }, categories }
    if (!stored) {
      return { ...base, registration: null, mapping: { groups: [], numbers: {} }, groups: [], teams: [], judges: [], unmapped: [], starts: { scheduled: [], unscheduled: [], notRegistered: [] }, music: { wanted: 0, scheduled: 0, attached: 0, missing: [] } }
    }
    const { file, mapping } = stored
    const { starts, unmapped } = startsOf(file, mapping)
    const comparison = compareWithPlan(starts, await findStoredPlan(tournamentId))
    const onDisk = await this.musicOnDisk(tournamentId)
    const attached = await listMusic(tournamentId)
    const withMusic = starts.filter(s => s.music)
    return {
      ...base,
      registration: {
        importedAt: new Date(stored.importedAt).toISOString(),
        exportedAt: file.exportedAt,
        eventName: file.event.eventName,
        eventDate: file.event.eventDate,
        definition: file.event.definition,
        clubs: file.clubs.length,
        persons: file.clubs.reduce((sum, c) => sum + c.persons.length, 0)
      },
      mapping,
      groups: groupsOf(file),
      teams: teamsOf(file, mapping),
      judges: file.clubs.flatMap(club => club.judges.map((judge) => {
        const person = club.persons.find(p => p.id === judge.personId)
        return { ...judge, name: person ? `${person.firstName} ${person.lastName}` : '?', clubName: club.clubName }
      })),
      unmapped,
      starts: comparison,
      music: {
        wanted: withMusic.length,
        scheduled: comparison.scheduled.filter(s => s.music).length,
        attached: comparison.scheduled.filter(s => s.music && s.performanceId && attached[s.performanceId]).length,
        missing: [...new Set(withMusic.map(s => s.music as string).filter(name => !onDisk.has(name)))]
      }
    }
  }

  private previewOf (read: ReadFile, stored: Stored | null, tournamentName: string): RegistrationPreview {
    const preview: RegistrationPreview = { errors: [...read.errors], warnings: [], event: null, exportedAt: null, clubs: 0, persons: 0, teams: 0, judges: 0, musicFiles: read.music?.size ?? 0, musicNamed: 0, added: [], removed: [], changed: [] }
    const file = read.file
    if (!file) return preview
    preview.event = { eventName: file.event.eventName, eventDate: file.event.eventDate }
    preview.exportedAt = file.exportedAt
    preview.clubs = file.clubs.length
    preview.persons = file.clubs.reduce((sum, c) => sum + c.persons.length, 0)
    preview.teams = file.clubs.reduce((sum, c) => sum + c.teams.length, 0)
    preview.judges = file.clubs.reduce((sum, c) => sum + c.judges.length, 0)
    const named = file.clubs.flatMap(c => c.teams.flatMap(t => Object.values(t.music)))
    preview.musicNamed = named.length
    if (file.event.eventName !== tournamentName) preview.warnings.push(`the registration is for "${file.event.eventName}", the tournament is called "${tournamentName}"`)
    if (stored && file.exportedAt < stored.file.exportedAt) preview.warnings.push(`this file is older (${file.exportedAt}) than the registration that was read (${stored.file.exportedAt})`)
    if (read.music) {
      const missing = named.filter(name => !read.music?.has(name))
      if (missing.length) preview.warnings.push(`${missing.length} music files are named in the registration and not in the zip file (e.g. ${missing[0]})`)
    } else if (named.length) {
      preview.warnings.push('the file comes without music: the music that is on this computer stays as it is')
    }
    const notSubmitted = file.clubs.filter(c => !c.submittedAt).map(c => c.clubName)
    if (notSubmitted.length) preview.warnings.push(`${notSubmitted.length} clubs have not submitted their registration: ${notSubmitted.join(', ')}`)

    // teams against what is stored, by their id in the portal
    const describe = (f: RegistrationFile) => new Map(f.clubs.flatMap(c => c.teams.map(t => [t.id, { label: teamLabel(t.teamName, c.clubName), text: JSON.stringify([t.teamName, t.discipline, t.ageClass, [...t.memberIds].sort(), t.music]) }] as const)))
    const before = stored ? describe(stored.file) : new Map<string, { label: string, text: string }>()
    const after = describe(file)
    for (const [id, team] of after) {
      const old = before.get(id)
      if (!old) preview.added.push(team.label)
      else if (old.text !== team.text) preview.changed.push(team.label)
    }
    for (const [id, team] of before) if (!after.has(id)) preview.removed.push(team.label)
    return preview
  }

  async preview (tournamentId: string, body: Buffer) {
    const context = await this.context(tournamentId)
    if (!context) return null
    return this.previewOf(readUpload(body), context.stored, context.tournament.tournamentName)
  }

  async read (tournamentId: string, body: Buffer) {
    const context = await this.context(tournamentId)
    if (!context) return null
    const upload = readUpload(body)
    const preview = this.previewOf(upload, context.stored, context.tournament.tournamentName)
    if (!upload.file || preview.errors.length) return { applied: false, preview }
    // what is mapped and numbered stays; groups that are new get suggestions
    const mapping = completeMapping(upload.file, context.stored?.mapping ?? null, context.categories)
    // teams that are new get their start number at once, where their group is numbered
    if (mapping.groups.some(g => g.firstNumber !== null)) mapping.numbers = assignNumbers(upload.file, mapping)
    await this.store(tournamentId, upload.file, mapping, true)

    // the music of a zip file replaces the music of the registration that was there
    if (upload.music) {
      const folder = resolveSound(musicFolder(tournamentId))
      if (folder) {
        await fs.rm(folder, { recursive: true, force: true })
        for (const [name, data] of upload.music) {
          const target = resolveSound(`${musicFolder(tournamentId)}/${name}`)
          // only files directly in the folder
          if (!target || dirname(target) !== folder) {
            preview.warnings.push(`music/${name} is left out: not a file name`)
            continue
          }
          await fs.mkdir(folder, { recursive: true })
          await fs.writeFile(target, data)
        }
      }
    }
    const attached = await this.attachMusic(tournamentId).catch((error) => {
      preview.warnings.push(`the music could not be given to the performances: ${error instanceof Error ? error.message : error}`)
      return 0
    })
    if (attached) preview.warnings.push(`${attached} performances of the plan got their music`)
    return { applied: true, preview }
  }

  async saveMapping (tournamentId: string, groups: GroupMapping[]) {
    const context = await this.context(tournamentId)
    if (!context) return null
    if (!context.stored) throw new Error('no registration was read for this tournament yet')
    if (!Array.isArray(groups)) throw new Error('groups are missing')
    const clean: GroupMapping[] = groups.map(g => ({
      discipline: String(g?.discipline ?? ''),
      ageClass: g?.ageClass ? String(g.ageClass) : null,
      // a part without a category is not mapped
      categories: Object.fromEntries(Object.entries(g?.categories ?? {}).filter(([, name]) => typeof name === 'string' && name.trim()).map(([part, name]) => [part, String(name).trim()])),
      firstNumber: g?.firstNumber === null || g?.firstNumber === undefined || (g.firstNumber as unknown) === '' ? null : Number(g.firstNumber)
    }))
    const problems = checkMapping(context.stored.file.event.definition, clean, context.categories.map(c => c.categoryName))
    if (problems.length) throw new Error(problems.join('; '))
    await this.store(tournamentId, context.stored.file, { ...context.stored.mapping, groups: clean, numbers: context.stored.mapping.numbers ?? {} }, false)
    // a start that is planned may be in the plan under its category already
    await this.attachMusic(tournamentId).catch(() => 0)
    return await this.getState(tournamentId)
  }

  async assignStartNumbers (tournamentId: string, renumber: boolean) {
    const context = await this.context(tournamentId)
    if (!context) return null
    if (!context.stored) throw new Error('no registration was read for this tournament yet')
    const { file, mapping } = context.stored
    if (!mapping.groups.some(g => g.firstNumber !== null)) throw new Error('no group has a first start number yet')
    await this.store(tournamentId, file, { ...mapping, numbers: assignNumbers(file, mapping, renumber) }, false)
    return await this.getState(tournamentId)
  }

  // A performance of the plan that has no music gets the one its team handed in for this part.
  // Music that was put there by hand (/admin/music) is never replaced.
  async attachMusic (tournamentId: string): Promise<number> {
    const context = await this.context(tournamentId)
    if (!context?.stored) return 0
    const { starts } = startsOf(context.stored.file, context.stored.mapping)
    if (!starts.some(s => s.music)) return 0
    const comparison = compareWithPlan(starts, await findStoredPlan(tournamentId))
    const existing = await listMusic(tournamentId)
    let attached = 0
    for (const start of comparison.scheduled) {
      if (!start.music || !start.performanceId || existing[start.performanceId]) continue
      const source = resolveSound(`${musicFolder(tournamentId)}/${start.music}`)
      if (!source) continue
      let data: Buffer
      try {
        data = await fs.readFile(source)
      } catch (error) {
        continue
      }
      // under the name of the team and what it shows, as the sound desk reads it
      await saveMusic(tournamentId, start.performanceId, `${start.performerName} - ${start.partName}${extname(start.music)}`, Readable.from([data]))
      attached++
    }
    return attached
  }

  // ---------- a suggestion for slots and fields (schedule.ts) ----------

  // the settings as they are stored or, the first time, as they would be by default, fitted to the registrations
  private async scheduleSettings (tournamentId: string, stored: Stored, input?: Partial<ScheduleSettings>): Promise<ScheduleSettings> {
    const saved = (stored.mapping.schedule ?? {}) as Partial<ScheduleSettings>
    const locations = (await this.getApplicationContext().tournament.listLocations(tournamentId)).map(l => l.locationName).filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    const from = input ?? saved
    // to start from: the fields the tournament has, if it has several; else four
    const fields = (Array.isArray(from.fields) && from.fields.length ? from.fields : locations.length > 1 ? locations : ['F1', 'F2', 'F3', 'F4']).map(f => String(f).trim()).filter(Boolean)
    const blocks: ScheduleBlock[] | undefined = Array.isArray(from.blocks)
      ? from.blocks.map(b => ({
        title: String(b?.title ?? '').trim() || 'Block',
        items: Array.isArray(b?.items) ? b.items.map(i => ({ discipline: String(i?.discipline ?? ''), ageClass: i?.ageClass ? String(i.ageClass) : null, part: String(i?.part ?? '') })) : [],
        fieldsPerSlot: Number(b?.fieldsPerSlot),
        minutesPerSlot: b?.minutesPerSlot === null || b?.minutesPerSlot === undefined || (b.minutesPerSlot as unknown) === '' ? null : Number(b.minutesPerSlot),
        // the judges of the block are set with the suggestion for the judges and travel along
        ...(Array.isArray(b?.panel) ? { panel: b.panel } : {})
      }))
      : undefined
    return {
      fields,
      firstSlot: from.firstSlot === undefined ? 1 : Number(from.firstSlot),
      startTime: from.startTime ? String(from.startTime) : null,
      blocks: fitBlocks(blocks, defaultBlocks(stored.file, stored.mapping, fields.length))
    }
  }

  async getSchedule (tournamentId: string): Promise<ScheduleState | null> {
    const context = await this.context(tournamentId)
    if (!context?.stored) return null
    const plan = await findStoredPlan(tournamentId)
    const comparison = compareWithPlan(startsOf(context.stored.file, context.stored.mapping).starts, plan)
    const judged = new Set(plan.filter(p => p.judged).map(p => p.performanceId))
    return {
      settings: await this.scheduleSettings(tournamentId, context.stored),
      scheduled: comparison.scheduled.length,
      unscheduled: comparison.unscheduled.length,
      judged: comparison.scheduled.filter(s => s.performanceId && judged.has(s.performanceId)).length,
      lastSlot: plan.reduce((max, p) => Math.max(max, p.slotNumber), 0)
    }
  }

  // The suggestion for the settings, what it does to the plan, and with apply: the plan changed accordingly.
  // mode "all": every start gets its slot anew (only as long as none of them is judged).
  // mode "open": the starts without a slot are added after the last slot of the plan; what is planned stays.
  async suggestSchedule (tournamentId: string, input: ScheduleInput, apply: boolean): Promise<ScheduleResult | null> {
    const context = await this.context(tournamentId)
    if (!context) return null
    const stored = context.stored
    if (!stored) throw new Error('no registration was read for this tournament yet')
    const mode = input?.mode === 'open' ? 'open' : 'all'
    const settings = await this.scheduleSettings(tournamentId, stored, input?.settings ?? {})
    const problems = checkSettings(settings)
    if (problems.length) throw new Error(problems.join('; '))
    await this.store(tournamentId, stored.file, { ...stored.mapping, schedule: settings }, false)

    const plan = await findStoredPlan(tournamentId)
    const comparison = compareWithPlan(startsOf(stored.file, stored.mapping).starts, plan)
    const byId = new Map(plan.map(p => [p.performanceId, p]))
    const judged = comparison.scheduled.filter(s => s.performanceId && byId.get(s.performanceId)?.judged).length
    if (mode === 'all' && judged) throw new Error(`${judged} starts are judged already: only the starts without a slot can be added now`)
    const open = new Set(comparison.unscheduled.map(s => s.performanceName))
    const lastSlot = plan.reduce((max, p) => Math.max(max, p.slotNumber), 0)
    const proposal = mode === 'open'
      ? proposeSchedule(stored.file, stored.mapping, { ...settings, firstSlot: Math.max(settings.firstSlot, lastSlot + 1) }, start => open.has(start.performanceName))
      : proposeSchedule(stored.file, stored.mapping, settings)
    if (comparison.notRegistered.length) proposal.warnings.push(`${comparison.notRegistered.length} performances of the plan are not registered: they keep their slot and field, which may be given to a start as well`)

    // as performances of the plan: a start that is planned keeps its name and its judges
    const stillThere = new Map(comparison.scheduled.map(s => [s.performanceName, s.performanceId ? byId.get(s.performanceId) : undefined]))
    const performances: PlannedPerformance[] = proposal.slots.flatMap(slot => slot.starts.map((start) => {
      const existing = stillThere.get(start.performanceName)
      return {
        performanceName: existing?.performanceName ?? start.performanceName,
        slotNumber: start.slotNumber,
        locationName: start.locationName,
        categoryName: start.categoryName,
        performerName: start.performerName,
        performerNumber: start.performerNumber ?? existing?.performerNumber ?? null,
        clubName: start.clubName,
        judges: existing?.judges ?? []
      }
    }))
    const result: ScheduleResult = { applied: false, mode, settings, proposal, plan: { errors: [], added: 0, changed: 0, unchanged: 0 } }
    if (!performances.length) {
      proposal.warnings.push(mode === 'open' ? 'every start has a slot already' : 'there is no start to place')
      return result
    }
    const planInput = { csv: planToCsv(context.tournament.tournamentName, performances), removeMissing: false }
    const preview = await this.getApplicationContext().tournament.previewPlan(tournamentId, planInput)
    if (!preview) return null
    result.plan = { errors: preview.errors, added: preview.added.length, changed: preview.changed.length, unchanged: preview.unchanged }
    if (apply && !preview.errors.length) {
      const applied = await this.getApplicationContext().tournament.applyPlan(tournamentId, planInput)
      result.applied = applied?.applied === true
      if (applied && !applied.applied) result.plan.errors.push('the plan could not be changed')
    }
    return result
  }

  // ---------- a suggestion for the judges (judges.ts) ----------

  // The blocks of the programme with their panels, and the starts of the plan as the suggestion needs them.
  private async judgingContext (tournamentId: string, stored: Stored, rulesetId: string | null, input?: JudgingInput) {
    const { file, mapping } = stored
    const schedule = await this.scheduleSettings(tournamentId, stored)
    const saved = (mapping.judging ?? {}) as Partial<JudgingSettings>
    const settings: JudgingSettings = {
      devices: Number(input?.settings?.devices ?? saved.devices ?? 12),
      buffer: Number(input?.settings?.buffer ?? saved.buffer ?? 1)
    }
    // the criteria of every category of the ruleset
    const categories = (await this.getApplicationContext().judging.listCategories(rulesetId)) ?? []
    const criteria = (await this.getApplicationContext().judging.listCriteria()) ?? []
    const criteriaOf = new Map(categories.map(c => [c.categoryName, [...new Set(criteria.filter(x => x.judgingRuleId === c.judgingRuleId).map(x => x.criteriaName))]]))

    const plan = await findStoredPlan(tournamentId)
    const byId = new Map(plan.map(p => [p.performanceId, p]))
    const teams = new Map(file.clubs.flatMap(club => club.teams.map(team => [team.id, team] as const)))
    const comparison = compareWithPlan(startsOf(file, mapping).starts, plan)
    const blockOf = (teamId: string, part: string) => {
      const team = teams.get(teamId)
      return schedule.blocks.findIndex(b => b.items.some(i => i.discipline === team?.discipline && (i.ageClass ?? null) === (team?.ageClass ?? null) && i.part === part))
    }
    const scheduled = comparison.scheduled.map((start) => {
      const performance = start.performanceId ? byId.get(start.performanceId) : undefined
      return { start, performance, block: blockOf(start.teamId, start.part), criteria: criteriaOf.get(start.categoryName) ?? [] }
    })

    const skills = file.event.definition.judgeSkills
    const blocks: JudgingBlock[] = schedule.blocks.map((block, i) => {
      const own = scheduled.filter(s => s.block === i)
      // by name: the same device judges the same criteria in every block
      const names = [...new Set(own.flatMap(s => s.criteria))].sort((x, y) => x.localeCompare(y))
      const wanted = input?.panels?.[i] ?? block.panel ?? []
      const defaults = defaultPanel(names, skills, block.title)
      // a seat per criteria the starts of the block have: as it was set, else the default
      const panel: PanelSeat[] = defaults.map((seat) => {
        const set = wanted.find(w => w?.criteriaName === seat.criteriaName)
        return set ? { criteriaName: seat.criteriaName, judges: Number(set.judges), skill: set.skill && skills.includes(set.skill) ? set.skill : null } : seat
      })
      return { title: block.title, starts: own.length, panel }
    })
    const judges: JudgeInfo[] = file.clubs.flatMap(club => club.judges.map((judge) => {
      const person = club.persons.find(p => p.id === judge.personId)
      return { personId: judge.personId, name: person ? `${person.firstName} ${person.lastName}` : '?', clubName: club.clubName, skills: judge.skills, availability: judge.availability }
    }))
    const toJudge: (StartToJudge & { performerName: string, performerNumber: number | null })[] = scheduled.filter(s => s.block >= 0).map(s => ({
      performanceName: s.performance?.performanceName ?? s.start.performanceName,
      slotNumber: s.start.slotNumber,
      locationName: s.start.locationName,
      clubName: s.start.clubName,
      memberIds: teams.get(s.start.teamId)?.memberIds ?? [],
      block: s.block,
      criteria: s.criteria,
      locked: s.performance?.judged === true,
      performerName: s.start.performerName,
      performerNumber: s.start.performerNumber
    }))
    const state: JudgingState = { settings, blocks, skills, judges: judges.length, planned: scheduled.length, judged: toJudge.filter(s => s.locked).length }
    return { schedule, state, judges, toJudge, plan }
  }

  async getJudging (tournamentId: string): Promise<JudgingState | null> {
    const context = await this.context(tournamentId)
    if (!context?.stored) return null
    return (await this.judgingContext(tournamentId, context.stored, context.tournament.rulesetId ?? null)).state
  }

  // The judges for every start that is planned and not judged yet: which device judges which criteria, and who
  // sits at it. With apply the plan gets them; slots and fields stay as they are.
  async suggestJudging (tournamentId: string, input: JudgingInput, apply: boolean): Promise<JudgingResult | null> {
    const context = await this.context(tournamentId)
    if (!context) return null
    if (!context.stored) throw new Error('no registration was read for this tournament yet')
    const { schedule, state, judges, toJudge, plan } = await this.judgingContext(tournamentId, context.stored, context.tournament.rulesetId ?? null, input ?? {})
    const titles = state.blocks.map(b => b.title)
    const panels = state.blocks.map(b => b.panel)
    const problems = checkJudging(state.settings, panels, titles)
    if (problems.length) throw new Error(problems.join('; '))
    // the panels are kept with their blocks
    const blocks = schedule.blocks.map((block, i) => ({ ...block, panel: panels[i] }))
    await this.store(tournamentId, context.stored.file, { ...context.stored.mapping, schedule: { ...schedule, blocks }, judging: state.settings }, false)

    const suggestion = suggestJudges(toJudge, panels, titles, judges, state.settings, schedule.fields)
    const slots: JudgingResult['slots'] = []
    for (const start of [...toJudge].sort((a, b) => a.slotNumber - b.slotNumber || a.locationName.localeCompare(b.locationName, undefined, { numeric: true }))) {
      if (!suggestion.seats[start.performanceName]) continue
      let slot = slots[slots.length - 1]
      if (!slot || slot.slotNumber !== start.slotNumber) {
        slot = { slotNumber: start.slotNumber, block: titles[start.block], starts: [] }
        slots.push(slot)
      }
      slot.starts.push({ locationName: start.locationName, performerName: start.performerName, performerNumber: start.performerNumber, clubName: start.clubName, seats: suggestion.seats[start.performanceName] })
    }
    const result: JudgingResult = { ...state, applied: false, slots, load: suggestion.load, warnings: suggestion.warnings, plan: { errors: [], changed: 0, unchanged: 0 } }
    if (state.judged) result.warnings.push(`${state.judged} starts are judged already: their judges stay as they are`)
    const stored = new Map(plan.map(p => [p.performanceName, p]))
    const performances: PlannedPerformance[] = Object.entries(suggestion.seats).flatMap(([performanceName, seats]) => {
      const performance = stored.get(performanceName)
      if (!performance) return []
      return [{
        performanceName,
        slotNumber: performance.slotNumber,
        locationName: performance.locationName,
        categoryName: performance.categoryName,
        performerName: performance.performerName,
        performerNumber: performance.performerNumber,
        clubName: performance.clubName,
        judges: seats.map(seat => ({ judgeId: seat.device, judgeName: seat.judgeName ?? '', criteriaName: seat.criteriaName }))
      }]
    })
    if (!performances.length) {
      result.warnings.push('no start of the registrations is planned and not judged: plan slots and fields first')
      return result
    }
    const planInput = { csv: planToCsv(context.tournament.tournamentName, performances), removeMissing: false }
    const preview = await this.getApplicationContext().tournament.previewPlan(tournamentId, planInput)
    if (!preview) return null
    result.plan = { errors: preview.errors, changed: preview.changed.length + preview.added.length, unchanged: preview.unchanged }
    if (apply && !preview.errors.length) {
      const applied = await this.getApplicationContext().tournament.applyPlan(tournamentId, planInput)
      result.applied = applied?.applied === true
      if (applied && !applied.applied) result.plan.errors.push('the plan could not be changed')
    }
    return result
  }

  async planTemplateCsv (tournamentId: string) {
    const context = await this.context(tournamentId)
    if (!context?.stored) return null
    const { starts } = startsOf(context.stored.file, context.stored.mapping)
    return planTemplateCsv(context.tournament.tournamentName, starts, await findStoredPlan(tournamentId))
  }

  // one row per member of a team, as the organiser kept it in a spreadsheet
  async participantsCsv (tournamentId: string) {
    const context = await this.context(tournamentId)
    if (!context?.stored) return null
    const { file, mapping } = context.stored
    const rows: unknown[][] = []
    for (const club of file.clubs) {
      for (const team of club.teams) {
        const discipline = file.event.definition.disciplines.find(d => d.key === team.discipline)
        for (const id of team.memberIds) {
          const p = club.persons.find(person => person.id === id)
          rows.push([mapping.numbers[team.id] ?? '', team.teamName, discipline?.name ?? team.discipline, team.ageClass ?? '', club.clubName, p?.lastName ?? '', p?.firstName ?? '', p?.gender ?? '', p?.birthDate ?? '', p?.birthDate?.slice(0, 4) ?? '', p?.nationality ?? '', p?.licenceNumber ?? ''])
        }
      }
    }
    rows.sort((a, b) => (Number(a[0]) || 1e9) - (Number(b[0]) || 1e9) || String(a[1]).localeCompare(String(b[1])) || String(a[5]).localeCompare(String(b[5])))
    return toCsv(['startNumber', 'team', 'discipline', 'ageClass', 'club', 'lastName', 'firstName', 'gender', 'birthDate', 'year', 'nationality', 'licenceNumber'], rows)
  }

  async judgesCsv (tournamentId: string) {
    const state = await this.getState(tournamentId)
    if (!state?.registration) return null
    return toCsv(['club', 'name', 'skills', 'availability', 'participant', 'remark'], state.judges.map(j => [j.clubName, j.name, j.skills.join('; '), j.availability ?? '', j.participant ? 'yes' : 'no', j.remark ?? '']))
  }
}
