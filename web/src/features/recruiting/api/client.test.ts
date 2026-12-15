import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../api/fetch-json.js'
import { createHttpRecruitingClient } from './client.js'
import { buildExampleData, exampleIds } from './example-data.js'
import { createMockRecruitingClient } from './mock.js'
import {
  applicationSchema,
  assessmentRowSchema,
  openingDetailSchema,
  openingRowSchema,
  openingSetupSchema,
} from './schemas.js'

const now = new Date('2026-12-15T15:00:00Z')

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('example data', () => {
  it('matches the recruiting api schemas', () => {
    const data = buildExampleData(now)
    for (const row of [...data.rows, ...data.draftRows]) openingRowSchema.parse(row)
    for (const opening of data.openings) openingDetailSchema.parse(opening)
    for (const setup of data.setups) openingSetupSchema.parse(setup)
    for (const application of data.applications) applicationSchema.parse(application)
    for (const assessment of data.assessments) assessmentRowSchema.parse(assessment)
  })
})

describe('http recruiting client', () => {
  it('reads and validates the openings list', async () => {
    const data = buildExampleData(now)
    const fetchFn = vi.fn(async () =>
      jsonResponse({ counts: { open: 4, draft: 1, closed: 23 }, metrics: data.metrics, openings: data.rows }),
    )
    const list = await createHttpRecruitingClient(fetchFn).listOpenings('open')
    expect(list.openings).toHaveLength(4)
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/recruiting/openings?status=open',
      expect.objectContaining({ credentials: 'same-origin' }),
    )
  })

  it('rejects a response that breaks the schema', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ counts: {}, openings: 'nope' }))
    await expect(createHttpRecruitingClient(fetchFn).listOpenings('open')).rejects.toThrow()
  })

  it('turns an error status into a typed error', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ error: 'not_found' }, 404))
    const failure = await createHttpRecruitingClient(fetchFn)
      .getOpening(exampleIds.sdrOpening)
      .catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ApiError)
    expect(failure).toMatchObject({ status: 404, path: `/api/recruiting/openings/${exampleIds.sdrOpening}` })
  })

  it('sends decisions and requests as json posts with encoded ids', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }))
    const client = createHttpRecruitingClient(fetchFn, '/base')
    await client.decide('a/b', 'send')
    await client.askAgent(exampleIds.sdrOpening, 'Chama mais gente de São Paulo')
    await client.askAboutApplication(exampleIds.marinaApplication, 'Resume a dinâmica')
    const [firstPath, firstInit] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(firstPath).toBe('/base/decisions/a%2Fb')
    expect(firstInit.method).toBe('POST')
    expect(JSON.parse(String(firstInit.body))).toEqual({ optionId: 'send' })
    expect(firstInit.headers).toMatchObject({ 'content-type': 'application/json' })
    const [secondPath, secondInit] = fetchFn.mock.calls[1] as unknown as [string, RequestInit]
    expect(secondPath).toBe(`/base/openings/${exampleIds.sdrOpening}/requests`)
    expect(JSON.parse(String(secondInit.body))).toEqual({ text: 'Chama mais gente de São Paulo' })
    const [thirdPath, thirdInit] = fetchFn.mock.calls[2] as unknown as [string, RequestInit]
    expect(thirdPath).toBe(`/base/applications/${exampleIds.marinaApplication}/requests`)
    expect(JSON.parse(String(thirdInit.body))).toEqual({ text: 'Resume a dinâmica' })
  })
})

describe('mock recruiting client', () => {
  const client = () => createMockRecruitingClient({ now: () => now })

  it('lists openings per status with the counts of every status', async () => {
    const mock = client()
    const open = await mock.listOpenings('open')
    expect(open.counts).toEqual({ open: 4, draft: 1, closed: 23 })
    expect(open.openings.map((o) => o.title)).toContain('SDR Júnior')
    expect((await mock.listOpenings('draft')).openings).toHaveLength(1)
    expect((await mock.listOpenings('closed')).openings).toHaveLength(0)
  })

  it('builds a detail and a setup for openings without hand written mocks', async () => {
    const mock = client()
    const detail = await mock.getOpening(exampleIds.designOpening)
    openingDetailSchema.parse(detail)
    expect(detail.stages.at(-1)?.actor).toEqual({
      type: 'person',
      person: expect.objectContaining({ name: 'Beatriz Lopes' }),
    })
    openingSetupSchema.parse(await mock.getOpeningSetup(exampleIds.designOpening))
  })

  it('answers not found for unknown ids', async () => {
    await expect(client().getOpening('00000000-0000-4000-8000-000000000999')).rejects.toMatchObject({
      status: 404,
    })
    await expect(client().getApplication('00000000-0000-4000-8000-000000000999')).rejects.toMatchObject({
      status: 404,
    })
  })

  it('removes a decision once decided and refuses an unknown option', async () => {
    const mock = client()
    const before = await mock.getOpening(exampleIds.sdrOpening)
    const decision = before.decisions[0]
    if (!decision) throw new Error('expected a decision')
    await expect(mock.decide(decision.id, 'nope')).rejects.toMatchObject({ status: 422 })
    await mock.decide(decision.id, 'send')
    const after = await mock.getOpening(exampleIds.sdrOpening)
    expect(after.decisions.map((d) => d.id)).not.toContain(decision.id)
    expect(mock.decisions).toEqual([{ decisionId: decision.id, optionId: 'send' }])
  })

  it('undoes only undoable activity', async () => {
    const mock = client()
    const { activity } = await mock.getOpening(exampleIds.sdrOpening)
    const undoable = activity.find((a) => a.undoable)
    const fixed = activity.find((a) => !a.undoable)
    if (!undoable || !fixed) throw new Error('expected both kinds of activity')
    await expect(mock.undoActivity(fixed.id)).rejects.toMatchObject({ status: 404 })
    await mock.undoActivity(undoable.id)
    expect((await mock.getOpening(exampleIds.sdrOpening)).activity.map((a) => a.id)).not.toContain(
      undoable.id,
    )
  })

  it('closes the current step when a candidate is approved or rejected', async () => {
    const mock = client()
    await mock.approveForOffer(exampleIds.marinaApplication)
    const approved = await mock.getApplication(exampleIds.marinaApplication)
    expect(approved.steps.at(-1)?.status).toBe('done')
    expect(approved.allowedActions).toEqual([])
    await mock.rejectWithFeedback(exampleIds.igorApplication)
    expect((await mock.getApplication(exampleIds.igorApplication)).steps.at(-1)?.status).toBe('failed')
  })

  it('records requests to the agent and hands out copies', async () => {
    const mock = client()
    await mock.askAgent(exampleIds.sdrOpening, 'Prioriza quem mora perto')
    expect(mock.requests).toEqual([{ openingId: exampleIds.sdrOpening, text: 'Prioriza quem mora perto' }])
    await mock.askAboutApplication(exampleIds.marinaApplication, 'Resume a dinâmica')
    expect(mock.applicationRequests).toEqual([
      { applicationId: exampleIds.marinaApplication, text: 'Resume a dinâmica' },
    ])
    await expect(
      mock.askAboutApplication('00000000-0000-4000-8000-000000000999', 'oi'),
    ).rejects.toMatchObject({
      status: 404,
    })
    const first = await mock.getOpening(exampleIds.sdrOpening)
    first.title = 'changed'
    expect((await mock.getOpening(exampleIds.sdrOpening)).title).toBe('SDR Júnior')
  })
})
