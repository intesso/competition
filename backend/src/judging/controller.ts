import Router from 'koa-router'
import { inputValidation } from '../../api/inputValidation'
import { applicationContext } from '../../applicationContext'
import { getBodyParser, respondWith, respondWithError } from '../lib/common'
import { RawPoint, RulesetInput } from './interfaces'

export const judgingController = new Router()

judgingController
  .use(getBodyParser())
  .post('/raw-points/import', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.importRawPoints(ctx.request.body as unknown as RawPoint[]))
  })
  .post('/raw-points', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.addRawPoint(ctx.request.body as RawPoint))
  })
  .get('/raw-points/judges', inputValidation.validate, (ctx) => {
    if (typeof ctx.query.performanceId !== 'string') {
      return respondWithError(ctx, 'performanceId queryParameter must be provided')
    }
    if (typeof ctx.query.judgeId !== 'string') {
      return respondWithError(ctx, 'judgeId queryParameter must be provided')
    }
    if (typeof ctx.query.criteriaId !== 'string') {
      return respondWithError(ctx, 'criteriaId queryParameter must be provided')
    }
    return respondWith(ctx, () => applicationContext.judging.getRawPointForJudge(ctx.query.performanceId as string, ctx.query.judgeId as string, ctx.query.criteriaId as string))
  })
  .get('/raw-points/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.getRawPoint(ctx.params.id as string))
  })
  .get('/raw-points', inputValidation.validate, (ctx) => {
    if (typeof ctx.query.performanceId !== 'string') {
      return respondWithError(ctx, 'performanceId queryParameter must be provided')
    }
    return respondWith(ctx, () => applicationContext.judging.listRawPoints(ctx.query.performanceId as string))
  })
  .delete('/raw-points/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.removeRawPoint(ctx.params.id as string))
  })
  .delete('/raw-points/performance/:performanceId', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.removeRawPoints(ctx.params.performanceId as string))
  })
  .get('/categories', inputValidation.validate, (ctx) => {
    // rulesetId: the categories of one ruleset (the ruleset of a tournament), else of all
    const rulesetId = (ctx.query.rulesetId as string) || null
    if (ctx.query.categoryName) {
      return respondWith(ctx, () => applicationContext.judging.getCategoryByName(ctx.query.categoryName as string, rulesetId))
    }
    return respondWith(ctx, () => applicationContext.judging.listCategories(rulesetId))
  })
  // rulesets: the versions of the judging rules, criteria, categories and combinations; `current` marks the one
  // new tournaments are judged by
  .get('/rulesets', (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.listRulesets())
  })
  // csv files of the definitions of a ruleset: { files: [text of a csv file, …] }. preview tells what they change,
  // apply changes it, completely or not at all
  .post('/rulesets/:id/definitions/preview', (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.previewDefinitions(ctx.params.id as string, (ctx.request.body as { files?: string[] }).files ?? []))
  })
  .post('/rulesets/:id/definitions/apply', (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.applyDefinitions(ctx.params.id as string, (ctx.request.body as { files?: string[] }).files ?? []))
  })
  // the stored definitions as a csv file: JudgingRule.csv, Category.csv, Criteria.csv or Combination.csv
  .get('/rulesets/:id/definitions/:file', async (ctx) => {
    const file = await applicationContext.judging.exportDefinitions(ctx.params.id as string, ctx.params.file as string)
    if (!file) {
      ctx.status = 404
      return
    }
    ctx.set('Content-Type', 'text/csv; charset=utf-8')
    ctx.set('Content-Disposition', `attachment; filename="${file.fileName}"`)
    ctx.body = '\uFEFF' + file.csv
  })
  // tests per category and discipline: { text } is the text of a JSON or csv file with test cases (rulesetTests.ts).
  // They run through the calculation engine with the definitions of the ruleset; nothing is stored.
  .post('/rulesets/:id/tests', (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.runRulesetTests(ctx.params.id as string, String((ctx.request.body as { text?: string }).text ?? '')))
  })
  // a csv file to start from: one test per category with every sub criteria
  .get('/rulesets/:id/tests/template', async (ctx) => {
    const csv = await applicationContext.judging.getRulesetTestTemplate(ctx.params.id as string)
    if (csv === null) {
      ctx.status = 404
      return
    }
    ctx.set('Content-Type', 'text/csv; charset=utf-8')
    ctx.set('Content-Disposition', 'attachment; filename="ruleset-tests.csv"')
    ctx.body = '\uFEFF' + csv
  })
  // the report definitions of a ruleset as one JSON object: { stored, definitions }; stored false: the ones built
  // into the program are used. ?download=true: the definitions alone as a file
  .get('/rulesets/:id/report-definitions', async (ctx) => {
    if (ctx.query.download !== 'true') return respondWith(ctx, () => applicationContext.judging.getReportDefinitionsInfo(ctx.params.id as string))
    const info = await applicationContext.judging.getReportDefinitionsInfo(ctx.params.id as string)
    if (!info) {
      ctx.status = 404
      return
    }
    ctx.set('Content-Type', 'application/json; charset=utf-8')
    ctx.set('Content-Disposition', 'attachment; filename="reportDefinitions.json"')
    ctx.body = JSON.stringify(info.definitions, null, 2)
  })
  // what a JSON file of report definitions changes, and storing it: the body is the JSON object
  .post('/rulesets/:id/report-definitions/preview', (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.previewReportDefinitions(ctx.params.id as string, ctx.request.body))
  })
  .put('/rulesets/:id/report-definitions', (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.saveReportDefinitions(ctx.params.id as string, ctx.request.body))
  })
  // name, version and organiser of a ruleset: { rulesetName, rulesetVersion, organiserId }
  .put('/rulesets/:id', (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.updateRuleset(ctx.params.id as string, ctx.request.body as unknown as RulesetInput))
  })
  .get('/categories/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.getCategory(ctx.params.id as string))
  })
  .get('/criteria', inputValidation.validate, (ctx) => {
    if (typeof ctx.query.categoryId === 'string' && typeof ctx.query.criteriaName === 'string') {
      return respondWith(ctx, () =>
        applicationContext.judging.getCriteriaByCategoryIdAndName(ctx.query.categoryId as string, ctx.query.criteriaName as string)
      )
    }
    if (typeof ctx.query.categoryId === 'string') {
      return respondWith(ctx, () =>
        applicationContext.judging.listCriteriaByCategoryId(ctx.query.categoryId as string)
      )
    }
    return respondWithError(ctx, 'categoryId queryParameter must be provided')
  })
  .get('/criteria/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.getCriteria(ctx.params.id as string))
  })
  .get('/combinations/:combinationId', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () =>
      applicationContext.judging.listWeightedCombination(ctx.params.combinationId as string)
    )
  })
  .get('/combinations', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.listWeightedCombinations((ctx.query.rulesetId as string) || null))
  })
  .get('/judging-rule/:id', inputValidation.validate, (ctx) => {
    return respondWith(ctx, () => applicationContext.judging.getJudgingRule(ctx.params.id as string))
  })
  .get('/judging-rule', inputValidation.validate, (ctx) => {
    if (typeof ctx.query.categoryId !== 'string') {
      return respondWithError(ctx, 'categoryId queryParameter must be provided')
    }
    return respondWith(ctx, () =>
      applicationContext.judging.getJudgingRuleByCategoryId(ctx.query.categoryId as string)
    )
  })
