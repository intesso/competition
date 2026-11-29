import Router from 'koa-router'
import { inputValidation } from '../../api/inputValidation'
import { applicationContext } from '../../applicationContext'
import { getBodyParser, respondWith } from '../lib/common'
import { Location, Performance, Performer, PlanInput, TournamentAndAddress, TournamentAthlete, TournamentJudge, TournamentPlan, TournamentQueueMode } from './interfaces'
import { PlannedPerformance } from './plan'
import { exportEventPackage } from '../eventPackage/export'

export const tournamentController = new Router()

tournamentController
  .use(getBodyParser())
  .use('/current', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => ({ tournamentName: process.env.CURRENT_TOURNAMENT }))
  })
  .post('/plan', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.planTournament(ctx.request.body as unknown as TournamentPlan[]))
  })
  // The event package of the tournament as a zip file: ruleset, plan, records, displays and results (see
  // eventPackage/export.ts). ?sound=true: with tracks, music and jingles
  .get('/:tournamentId/package', async (ctx) => {
    const exported = await exportEventPackage(applicationContext, ctx.params.tournamentId as string, { sound: ctx.query.sound === 'true' })
    if (!exported) {
      ctx.status = 404
      return
    }
    ctx.set('Content-Type', 'application/zip')
    ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(exported.fileName)}"; filename*=UTF-8''${encodeURIComponent(exported.fileName)}`)
    ctx.body = exported.zip
  })
  // ---------- managing the plan of a tournament ----------
  // the stored plan with what is needed to edit it
  .get('/:tournamentId/plan/managed', (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.getManagedPlan(ctx.params.tournamentId as string))
  })
  // what applying a plan would do: { csv | rows, removeMissing }
  .post('/:tournamentId/plan/preview', (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.previewPlan(ctx.params.tournamentId as string, ctx.request.body as PlanInput))
  })
  // apply a plan, completely or not at all: { csv | rows, removeMissing, confirmJudgements }
  .post('/:tournamentId/plan/apply', (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.applyPlan(ctx.params.tournamentId as string, ctx.request.body as PlanInput))
  })
  // the stored plan as a csv file in the format of a plan file
  .get('/:tournamentId/plan/export', async (ctx) => {
    const file = await applicationContext.tournament.exportPlanCsv(ctx.params.tournamentId as string)
    if (!file) {
      ctx.status = 404
      return
    }
    ctx.set('Content-Type', 'text/csv; charset=utf-8')
    ctx.set('Content-Disposition', `attachment; filename="${file.fileName}"`)
    // the byte order mark makes Excel read the umlauts
    ctx.body = '\uFEFF' + file.csv
  })
  // one performance of the plan: { performance, confirmJudgements }; POST adds one, PUT changes one
  .post('/:tournamentId/plan/performances', (ctx) => {
    const body = ctx.request.body as { performance?: Partial<PlannedPerformance>, confirmJudgements?: boolean }
    return respondWith(ctx, () => applicationContext.tournament.savePlannedPerformance(ctx.params.tournamentId as string, null, body.performance ?? {}, body.confirmJudgements === true))
  })
  .put('/:tournamentId/plan/performances/:performanceId', (ctx) => {
    const body = ctx.request.body as { performance?: Partial<PlannedPerformance>, confirmJudgements?: boolean }
    return respondWith(ctx, () => applicationContext.tournament.savePlannedPerformance(ctx.params.tournamentId as string, ctx.params.performanceId as string, body.performance ?? {}, body.confirmJudgements === true))
  })
  .delete('/:tournamentId/plan/performances/:performanceId', (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.removePlannedPerformance(ctx.params.tournamentId as string, ctx.params.performanceId as string, ctx.query.confirmJudgements === 'true'))
  })
  .get('/:tournamentId/plan', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.getTournamentPlan(ctx.params.tournamentId as string))
  })
  .get('/:tournamentId/queue', inputValidation.validate, (ctx) => {
    if (ctx.query.judgeId) {
      return respondWith(ctx, () => applicationContext.tournament.getCurrentTournamentQueueForJudge(ctx.params.tournamentId, ctx.query.judgeId as string, ctx.query.viewer === 'true'))
    }
    return respondWith(ctx, () => applicationContext.tournament.getCurrentTournamentQueue(ctx.params.tournamentId))
  })
  .delete('/:tournamentId/queue/DANGER', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.removeTournamentQueueForTournamentDANGER(ctx.params.tournamentId))
  })
  .put('/:tournamentId/queue/next', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.moveTournamentQueueToNextSlot(ctx.params.tournamentId as string))
  })
  .put('/:tournamentId/queue/back', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.moveTournamentQueueToPreviousSlot(ctx.params.tournamentId as string))
  })
  .put('/:tournamentId/queue/:slotNumber', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.setTournamentQueueSlot(ctx.params.tournamentId as string, parseInt(ctx.params.slotNumber)))
  })
  .put('/:tournamentId/queue/mode/:mode', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.setTournamentQueueMode(ctx.params.tournamentId as string, ctx.params.mode as TournamentQueueMode))
  })
  .post('/:tournamentId/athletes', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.addTournamentAthlete(ctx.request.body as TournamentAthlete))
  })
  .get('/:tournamentId/athletes/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.getTournamentAthlete(ctx.params.id as string))
  })
  .get('/:tournamentId/athletes', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.listTournamentAthletes(ctx.params.tournamentId as string))
  })
  .post('/:tournamentId/performers', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.addPerformer(ctx.request.body as Performer))
  })
  .get('/:tournamentId/performers/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.getPerformer(ctx.params.id as string))
  })
  .get('/:tournamentId/performers', inputValidation.validate, (ctx) => {
    if (ctx.query.performerName) {
      return respondWith(ctx, () => applicationContext.tournament.getPerformerByName(ctx.params.tournamentId as string, ctx.params.id as string))
    }
    return respondWith(ctx, () => applicationContext.tournament.listPerformer(ctx.params.tournamentId as string))
  })
  .post('/:tournamentId/judges', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.addTournamentJudge(ctx.request.body as TournamentJudge))
  })
  .get('/:tournamentId/judges/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.getTournamentJudge(ctx.params.id as string))
  })
  .get('/:tournamentId/judges', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.listTournamentJudges(ctx.params.tournamentId as string))
  })
  .get('/:tournamentId', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.getTournament(ctx.params.tournamentId as string))
  })
  // the ruleset the tournament is judged by: { rulesetId } (only while it has no performances)
  .put('/:tournamentId/ruleset', (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.setTournamentRuleset(ctx.params.tournamentId as string, String((ctx.request.body as { rulesetId?: string }).rulesetId || '')))
  })
  // organiser and host of the tournament: { organiserId, hostId } (ids of organisations, null: not set)
  .put('/:tournamentId/organisations', (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.setTournamentOrganisations(ctx.params.tournamentId as string, ctx.request.body as { organiserId?: string | null, hostId?: string | null }))
  })
  .get('/:tournamentId/categories', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.listTournamentCategories(ctx.params.tournamentId as string))
  })
  .post('/', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.addTournament(ctx.request.body as TournamentAndAddress))
  })
  .get('/', inputValidation.validate, (ctx) => {
    if (ctx.query.tournamentName) {
      return respondWith(ctx, () => applicationContext.tournament.getTournamentByName(ctx.query.tournamentName as string))
    }
    return respondWith(ctx, () => applicationContext.tournament.listTournaments())
  })
  .post('/:tournamentId/locations', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.addLocation(ctx.request.body as unknown as Location))
  })
  .put('/:tournamentId/locations/:locationId', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.modifyLocation(ctx.request.body as unknown as Location))
  })
  .delete('/:tournamentId/locations/:locationId', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.removeLocation(ctx.request.body as unknown as Location))
  })
  .get('/:tournamentId/locations/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.getLocation(ctx.params.id as string))
  })
  .get('/:tournamentId/locations', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.listLocations(ctx.params.tournamentId as string))
  })
  .post('/:tournamentId/performances', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.addPerformance(ctx.request.body as unknown as Performance))
  })
  .get('/:tournamentId/performances', inputValidation.validate, (ctx) => {
    if (ctx.query.performanceName) {
      return respondWith(ctx, () => applicationContext.tournament.getPerformanceByName(ctx.params.tournamentId as string, ctx.query.performanceName as string))
    }
    return respondWith(ctx, () => applicationContext.tournament.listPerformances(ctx.params.tournamentId as string))
  })
  .get('/:tournamentId/performances/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.getPerformance(ctx.params.id as string))
  })
  .put('/:tournamentId/performances/:id/disqualified/:disqualified', inputValidation.validate, (ctx) => {
    const disqualified = ctx.params.disqualified.toLowerCase() === 'true'
    return respondWith(ctx, () => applicationContext.tournament.disqualifyPerformance(ctx.params.id as string, disqualified))
  })
  .delete('/:tournamentId/performances/:id/points', inputValidation.validate, async (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.removePointsForPerformance(ctx.params.id as string))
  })
  .delete('/:tournamentId/points/DANGER', inputValidation.validate, async (ctx) => {
    return respondWith(ctx, () => applicationContext.tournament.removePointsForTournamentDANGER(ctx.params.tournamentId as string))
  })
