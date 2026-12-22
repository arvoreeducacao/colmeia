import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../api/fetch-json.js'
import { fixtureSession } from '../../../session/fixture-session.js'
import { createHttpRecruitingClient } from './client.js'
import { buildExampleData, exampleIds } from './example-data.js'
import { createMockRecruitingClient } from './mock.js'
import {
  applicationCardsSchema,
  applicationSchema,
  assessmentRowSchema,
  companyGuidanceSchema,
  openingDetailSchema,
  openingGuidanceSchema,
  openingRowSchema,
  openingSetupSchema,
  rejectionsReviewSchema,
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
    for (const review of Object.values(data.rejections)) rejectionsReviewSchema.parse(review)
    companyGuidanceSchema.parse({ company: data.guidance.company })
    for (const opening of Object.values(data.guidance.openings)) {
      openingGuidanceSchema.parse({ company: data.guidance.company, opening })
    }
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

  it('reads the opening text and saves only the text', async () => {
    const text = {
      title: 'SDR Júnior',
      summary: 'Você conversa com escolas.',
      responsibilities: ['Ligar'],
      requirements: ['Ouvir'],
    }
    const workplace = { mode: 'remote', city: null, onsiteDays: null }
    const opening = {
      id: exampleIds.sdrOpening,
      title: text.title,
      status: 'open',
      slug: 'sdr-junior',
      draft: { ...text, teamName: null, workplace, contract: null, pay: null },
    }
    const fetchFn = vi.fn(async () => jsonResponse({ opening }))
    const client = createHttpRecruitingClient(fetchFn)
    expect(await client.getOpeningText(opening.id)).toEqual(opening)
    expect(fetchFn).toHaveBeenLastCalledWith(
      `/api/recruiting/openings/${opening.id}/draft`,
      expect.objectContaining({ credentials: 'same-origin' }),
    )
    expect(await client.saveOpeningText(opening.id, text)).toEqual(opening)
    expect(fetchFn).toHaveBeenLastCalledWith(
      `/api/recruiting/openings/${opening.id}/text`,
      expect.objectContaining({ method: 'PUT', body: JSON.stringify(text) }),
    )
  })

  it('reads and marks the insider of an application', async () => {
    const insider = { personId: 'p-1', name: 'Rita', markedBy: 'Thaliny', readAt: null, reading: null }
    const fetchFn = vi.fn(async () => jsonResponse({ insider }))
    const client = createHttpRecruitingClient(fetchFn)
    expect(await client.getApplicationInsider('app-1')).toEqual(insider)
    expect(await client.markApplicationInsider('app-1', 'p-1')).toEqual(insider)
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/api/recruiting/applications/app-1/insider',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ personId: 'p-1' }) }),
    )
  })

  it('keeps the bring-back request alive when the page closes', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}))
    await createHttpRecruitingClient(fetchFn).undoActivity('activity-1')
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/recruiting/activities/activity-1/undo',
      expect.objectContaining({ method: 'POST', keepalive: true }),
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

  it('sends the answer to a question the AI left for the people team', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }))
    await createHttpRecruitingClient(fetchFn, '/base').answerTeamQuestion('a/b', 'c', 'Uma por mês.')
    const [path, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe('/base/applications/a%2Fb/team-questions/c/answer')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ answer: 'Uma por mês.' })
  })

  it('sends decisions and requests as json posts with encoded ids', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }))
    const client = createHttpRecruitingClient(fetchFn, '/base')
    await client.decide('a/b', 'send')
    await client.askAboutApplication(exampleIds.marinaApplication, 'Resume a dinâmica')
    const [firstPath, firstInit] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(firstPath).toBe('/base/decisions/a%2Fb')
    expect(firstInit.method).toBe('POST')
    expect(JSON.parse(String(firstInit.body))).toEqual({ optionId: 'send' })
    expect(firstInit.headers).toMatchObject({ 'content-type': 'application/json' })
    const [secondPath, secondInit] = fetchFn.mock.calls[1] as unknown as [string, RequestInit]
    expect(secondPath).toBe(`/base/applications/${exampleIds.marinaApplication}/requests`)
    expect(JSON.parse(String(secondInit.body))).toEqual({ text: 'Resume a dinâmica' })
  })

  it('posts a request to the opening and gets back the line the feed shows', async () => {
    const request = {
      id: '00000000-0000-4000-8000-000000000999',
      text: 'Chama mais gente de São Paulo',
      author: { id: '00000000-0000-4000-8000-000000000102', name: 'Pedro Almeida' },
      at: '2026-12-16T13:00:00.000Z',
      status: 'working',
      answer: null,
      answeredAt: null,
    }
    const fetchFn = vi.fn(async () => jsonResponse({ received: true, request }, 202))
    const client = createHttpRecruitingClient(fetchFn, '/base')
    expect(await client.askAgent(exampleIds.sdrOpening, 'Chama mais gente de São Paulo')).toEqual(request)
    expect(await client.retryRequest('o/1', 'r/1')).toEqual(request)
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([path]) => path)).toEqual([
      `/base/openings/${exampleIds.sdrOpening}/requests`,
      '/base/openings/o%2F1/requests/r%2F1/retry',
    ])
    expect(JSON.parse(String(calls[0]?.[1].body))).toEqual({ text: 'Chama mais gente de São Paulo' })
    const draft = createHttpRecruitingClient(vi.fn(async () => jsonResponse({ received: true }, 202)))
    expect(await draft.askAgent(exampleIds.draftOpening, 'Faixa acima')).toBeNull()
  })
})

describe('http recruiting client setup writes', () => {
  it('posts setup changes and validates the setup it gets back', async () => {
    const setup = buildExampleData(now).setups[0]
    const fetchFn = vi.fn(async () => jsonResponse(setup))
    const client = createHttpRecruitingClient(fetchFn, '/base')
    expect((await client.setPassRule('o/1', 's/1', 'nota 8 ou mais')).title).toBe('SDR Júnior')
    await client.testOpeningSetup('o/1', 40)
    await client.publishOpeningSetup('o/1')
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([path]) => path)).toEqual([
      '/base/openings/o%2F1/setup/stages/s%2F1/pass-rule',
      '/base/openings/o%2F1/setup/test',
      '/base/openings/o%2F1/setup/publish',
    ])
    expect(calls.every(([, init]) => init.method === 'POST')).toBe(true)
    expect(JSON.parse(String(calls[0]?.[1].body))).toEqual({ rule: 'nota 8 ou mais' })
    expect(JSON.parse(String(calls[1]?.[1].body))).toEqual({ sample: 40 })
    expect(calls[0]?.[1].headers).toMatchObject({ 'content-type': 'application/json' })
  })

  it('puts the devolutiva channel and validates the setup it gets back', async () => {
    const setup = buildExampleData(now).setups[0]
    const fetchFn = vi.fn(async () => jsonResponse({ ...setup, feedbackChannel: 'whatsapp_or_email' }))
    const client = createHttpRecruitingClient(fetchFn, '/base')
    expect((await client.setFeedbackChannel('o/1', 'whatsapp_or_email')).feedbackChannel).toBe(
      'whatsapp_or_email',
    )
    const [path, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe('/base/openings/o%2F1/setup/feedback-channel')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(String(init.body))).toEqual({ channel: 'whatsapp_or_email' })
  })

  it('adds and removes a trial and reads the setup again', async () => {
    const setup = buildExampleData(now).setups[0]
    const fetchFn = vi.fn(async (_path: string, init?: RequestInit) =>
      init?.method ? new Response(JSON.stringify({ opening: {} }), { status: 201 }) : jsonResponse(setup),
    )
    const client = createHttpRecruitingClient(fetchFn, '/base')
    const added = await client.addTrial('o/1', { kind: 'sales_call', after: 'group', minScore: 8 })
    expect(added.title).toBe('SDR Júnior')
    await client.removeTrial('o/1', 'coding')
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit | undefined][]
    expect(calls.map(([path, init]) => `${init?.method ?? 'GET'} ${path}`)).toEqual([
      'POST /base/openings/o%2F1/trials',
      'GET /base/openings/o%2F1/setup',
      'DELETE /base/openings/o%2F1/trials/coding',
      'GET /base/openings/o%2F1/setup',
    ])
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({
      kind: 'sales_call',
      after: 'group',
      minScore: 8,
    })
    expect(calls[2]?.[1]?.body).toBeUndefined()
  })

  it('reports a refused trial with its status', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 409 }))
    await expect(createHttpRecruitingClient(fetchFn).removeTrial('o', 'sales_call')).rejects.toMatchObject({
      status: 409,
    })
  })

  it('rejects a setup response that breaks the schema', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ openingId: 'nope' }))
    await expect(createHttpRecruitingClient(fetchFn).publishOpeningSetup('o')).rejects.toThrow()
  })
})

describe('http recruiting client guidance', () => {
  it('reads and writes the company and opening guidance with PUT', async () => {
    const { company, openings } = buildExampleData(now).guidance
    const opening = openings[exampleIds.sdrOpening] ?? null
    const fetchFn = vi.fn(async (path: string) =>
      jsonResponse(path.includes('/openings/') ? { company, opening } : { company }),
    )
    const client = createHttpRecruitingClient(fetchFn as unknown as typeof fetch, '/base')
    expect((await client.getCompanyGuidance()).company?.body).toBe(company?.body)
    expect((await client.setCompanyGuidance('Texto novo')).company?.updatedBy?.name).toBe('Joana Ribeiro')
    expect((await client.getOpeningGuidance('o/1')).opening?.body).toBe(opening?.body)
    await client.setOpeningGuidance('o/1', '')
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([path, init]) => `${init.method ?? 'GET'} ${path}`)).toEqual([
      'GET /base/guidance',
      'PUT /base/guidance',
      'GET /base/openings/o%2F1/guidance',
      'PUT /base/openings/o%2F1/guidance',
    ])
    expect(JSON.parse(String(calls[1]?.[1].body))).toEqual({ body: 'Texto novo' })
    expect(JSON.parse(String(calls[3]?.[1].body))).toEqual({ body: '' })
  })

  it('reads a missing guidance as null and rejects a broken one', async () => {
    const empty = vi.fn(async () => jsonResponse({ company: null, opening: null }))
    expect(await createHttpRecruitingClient(empty).getOpeningGuidance('o')).toEqual({
      company: null,
      opening: null,
    })
    const broken = vi.fn(async () => jsonResponse({ company: { body: '' } }))
    await expect(createHttpRecruitingClient(broken).getCompanyGuidance()).rejects.toThrow()
  })
})

describe('http recruiting client rejections', () => {
  it('reads and validates the rejections review of an opening', async () => {
    const review = buildExampleData(now).rejections[exampleIds.sdrOpening]
    const fetchFn = vi.fn(async () => jsonResponse(review))
    const found = await createHttpRecruitingClient(fetchFn, '/base').getRejections('o/1')
    expect(found.rejections).toHaveLength(3)
    expect(fetchFn).toHaveBeenCalledWith('/base/openings/o%2F1/rejections', expect.anything())
  })

  it('rejects a review that breaks the schema', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ rejections: [{ applicationId: 'x' }], byStage: [] }))
    await expect(createHttpRecruitingClient(fetchFn).getRejections('o')).rejects.toThrow()
  })

  it('reads who holds a conversation from the applications of the opening', async () => {
    const card = {
      id: exampleIds.marinaApplication,
      candidate: { name: 'Marina Duarte', city: null },
      stage: 'leader',
      takenOverBy: fixtureSession.person.id,
      takenOverAt: '2026-12-15T14:00:00.000Z',
    }
    const other = { ...card, id: exampleIds.igorApplication, takenOverBy: null, takenOverAt: null }
    const fetchFn = vi.fn(async () => jsonResponse({ applications: [other, card] }))
    const hold = await createHttpRecruitingClient(fetchFn).getConversationHold(
      exampleIds.sdrOpening,
      exampleIds.marinaApplication,
    )
    expect(hold).toEqual({
      id: exampleIds.marinaApplication,
      takenOverBy: fixtureSession.person.id,
      takenOverAt: '2026-12-15T14:00:00.000Z',
    })
    expect(fetchFn).toHaveBeenCalledWith(
      `/api/recruiting/openings/${exampleIds.sdrOpening}/applications`,
      expect.objectContaining({ credentials: 'same-origin' }),
    )
    const missing = await createHttpRecruitingClient(fetchFn)
      .getConversationHold(exampleIds.sdrOpening, exampleIds.liviaApplication)
      .catch((error: unknown) => error)
    expect(missing).toBeInstanceOf(ApiError)
    expect((missing as ApiError).status).toBe(404)
  })

  it('takes over, writes and hands back with posts to the application', async () => {
    const held = { id: exampleIds.marinaApplication, stage: 'leader', status: 'active' }
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/takeover')) {
        return jsonResponse({
          application: { ...held, takenOverBy: fixtureSession.person.id, takenOverAt: now.toISOString() },
        })
      }
      if (url.endsWith('/handback')) {
        return jsonResponse({ application: { ...held, takenOverBy: null, takenOverAt: null } })
      }
      return jsonResponse(
        { message: { id: exampleIds.marinaApplication, channel: 'whatsapp', at: now.toISOString() } },
        201,
      )
    })
    const http = createHttpRecruitingClient(fetchFn)
    const base = `/api/recruiting/applications/${exampleIds.marinaApplication}`
    expect((await http.takeOverConversation(exampleIds.marinaApplication)).takenOverBy).toBe(
      fixtureSession.person.id,
    )
    await http.writeToCandidate(exampleIds.marinaApplication, 'Oi, Marina!')
    expect((await http.handBackConversation(exampleIds.marinaApplication)).takenOverBy).toBeNull()
    expect(fetchFn).toHaveBeenNthCalledWith(
      1,
      `${base}/takeover`,
      expect.objectContaining({ method: 'POST' }),
    )
    expect(fetchFn).toHaveBeenNthCalledWith(
      2,
      `${base}/messages`,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ text: 'Oi, Marina!' }) }),
    )
    expect(fetchFn).toHaveBeenNthCalledWith(
      3,
      `${base}/handback`,
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('reports a refused message with its status', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ error: 'invalid_state' }, 409))
    const failure = await createHttpRecruitingClient(fetchFn)
      .writeToCandidate(exampleIds.marinaApplication, 'Oi')
      .catch((error: unknown) => error)
    expect((failure as ApiError).status).toBe(409)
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
    await mock.decide(decision.id, 'review')
    const after = await mock.getOpening(exampleIds.sdrOpening)
    expect(after.decisions.map((d) => d.id)).not.toContain(decision.id)
    expect(mock.decisions).toEqual([{ decisionId: decision.id, optionId: 'review' }])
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

  it('holds a conversation for the viewer, writes in the thread and hands it back', async () => {
    const mock = client()
    const id = exampleIds.marinaApplication
    expect(await mock.getConversationHold(exampleIds.sdrOpening, id)).toEqual({
      id,
      takenOverBy: null,
      takenOverAt: null,
    })
    await expect(mock.handBackConversation(id)).rejects.toMatchObject({ status: 409 })
    await mock.writeToCandidate(id, '  Oi, Marina! Aqui é a Marta.  ')
    const written = await mock.getApplication(id)
    expect(written.evidence.messages.at(-1)).toMatchObject({
      channel: 'whatsapp',
      from: 'person',
      onBehalfOf: fixtureSession.person.name,
      text: 'Oi, Marina! Aqui é a Marta.',
    })
    applicationSchema.parse(written)
    const held = await mock.getConversationHold(exampleIds.sdrOpening, id)
    expect(held.takenOverBy).toBe(fixtureSession.person.id)
    expect(await mock.takeOverConversation(id)).toEqual(held)
    expect((await mock.handBackConversation(id)).takenOverBy).toBeNull()
    await expect(mock.writeToCandidate(id, '   ')).rejects.toMatchObject({ status: 400 })
    await expect(mock.getConversationHold(exampleIds.engineeringOpening, id)).rejects.toMatchObject({
      status: 404,
    })
    applicationCardsSchema.parse({ applications: [held] })
  })

  it('records requests to the agent and hands out copies', async () => {
    const mock = client()
    const asked = await mock.askAgent(exampleIds.sdrOpening, 'Prioriza quem mora perto')
    expect(mock.requests).toEqual([{ openingId: exampleIds.sdrOpening, text: 'Prioriza quem mora perto' }])
    expect(asked).toMatchObject({ text: 'Prioriza quem mora perto', status: 'answered' })
    expect((await mock.getOpening(exampleIds.sdrOpening)).requests[0]?.id).toBe(asked?.id)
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

  it('changes a pass rule in the draft and records the change once', async () => {
    const mock = client()
    const before = await mock.getOpeningSetup(exampleIds.sdrOpening)
    expect(before.draftChanges).toBe(2)
    const changed = await mock.setPassRule(exampleIds.sdrOpening, 'ai-test', 'nota 8 ou mais')
    expect(changed.stages.find((s) => s.id === 'ai-test')?.passRule.current).toBe('nota 8 ou mais')
    expect(changed.changes.at(-1)).toEqual({
      label: 'Prova de IA · para passar',
      before: 'nota 7 ou mais',
      after: 'nota 8 ou mais',
    })
    expect(changed.draftChanges).toBe(3)
    expect(changed.test).toBeNull()
    const again = await mock.setPassRule(exampleIds.sdrOpening, 'ai-test', 'nota 6 ou mais')
    expect(again.changes.at(-1)?.before).toBe('nota 7 ou mais')
    expect(again.draftChanges).toBe(3)
    const back = await mock.setPassRule(exampleIds.sdrOpening, 'ai-test', 'nota 7 ou mais')
    expect(back.draftChanges).toBe(2)
  })

  it('adds a trial after the chosen stage and removes it', async () => {
    const mock = client()
    const added = await mock.addTrial(exampleIds.sdrOpening, { kind: 'coding', after: 'group', minScore: 8 })
    const ids = added.stages.map((stage) => stage.id)
    expect(ids.slice(-3)).toEqual(['group', 'coding', 'leader'])
    const trial = added.stages.find((stage) => stage.id === 'coding')
    expect(trial?.name).toBe('Entrevista de código')
    expect(trial?.passRule.current).toBe('nota 8 ou mais')
    expect(trial?.passRule.options).toContain('nota 5 ou mais')
    openingSetupSchema.parse(added)
    const removed = await mock.removeTrial(exampleIds.sdrOpening, 'coding')
    expect(removed.stages.map((stage) => stage.id)).not.toContain('coding')
  })

  it('refuses a repeated trial, a trial after the last stage and an unknown trial', async () => {
    const mock = client()
    await mock.addTrial(exampleIds.sdrOpening, { kind: 'sales_call', after: 'screening', minScore: 7 })
    await expect(
      mock.addTrial(exampleIds.sdrOpening, { kind: 'sales_call', after: 'group', minScore: 7 }),
    ).rejects.toMatchObject({ status: 409 })
    await expect(
      mock.addTrial(exampleIds.sdrOpening, { kind: 'coding', after: 'leader', minScore: 7 }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(mock.removeTrial(exampleIds.sdrOpening, 'coding')).rejects.toMatchObject({ status: 404 })
  })

  it('refuses an unknown stage or a rule outside the options', async () => {
    const mock = client()
    await expect(mock.setPassRule(exampleIds.sdrOpening, 'nope', 'nota 7 ou mais')).rejects.toMatchObject({
      status: 404,
    })
    await expect(mock.setPassRule(exampleIds.sdrOpening, 'ai-test', 'nota 10')).rejects.toMatchObject({
      status: 422,
    })
  })

  it('keeps the devolutiva channel of the opening, starting on e-mail', async () => {
    const mock = client()
    expect((await mock.getOpeningSetup(exampleIds.sdrOpening)).feedbackChannel).toBe('email')
    expect((await mock.setFeedbackChannel(exampleIds.sdrOpening, 'whatsapp_and_email')).feedbackChannel).toBe(
      'whatsapp_and_email',
    )
    expect((await mock.getOpeningSetup(exampleIds.sdrOpening)).feedbackChannel).toBe('whatsapp_and_email')
    expect((await mock.getOpeningSetup(exampleIds.designOpening)).feedbackChannel).toBe('email')
  })

  it('tests and publishes a draft, and refuses both without one', async () => {
    const mock = client()
    const tested = await mock.testOpeningSetup(exampleIds.sdrOpening, 40)
    expect(tested.test).toMatchObject({ done: 40, total: 40, flipped: 3 })
    const published = await mock.publishOpeningSetup(exampleIds.sdrOpening)
    expect(published).toMatchObject({ draftChanges: null, changes: [], test: null })
    await expect(mock.publishOpeningSetup(exampleIds.sdrOpening)).rejects.toMatchObject({ status: 409 })
    await expect(mock.testOpeningSetup(exampleIds.sdrOpening, 40)).rejects.toMatchObject({ status: 409 })
    expect((await mock.getOpeningSetup(exampleIds.sdrOpening)).draftChanges).toBeNull()
  })

  it('saves, trims and clears the guidance', async () => {
    const mock = client()
    const saved = await mock.setOpeningGuidance(exampleIds.sdrOpening, '  Conta atendimento em escola.  ')
    expect(saved.opening).toMatchObject({
      body: 'Conta atendimento em escola.',
      updatedBy: { name: 'Joana Ribeiro' },
    })
    expect(saved.company?.body).toContain('trajetória')
    expect((await mock.setCompanyGuidance('   ')).company).toBeNull()
    expect((await mock.getOpeningGuidance(exampleIds.sdrOpening)).company).toBeNull()
    expect((await mock.getOpeningGuidance(exampleIds.engineeringOpening)).opening).toBeNull()
    await expect(mock.getOpeningGuidance('missing')).rejects.toBeInstanceOf(ApiError)
  })

  it('lists the rejections of an opening and an empty review for the others', async () => {
    const mock = client()
    expect((await mock.getRejections(exampleIds.sdrOpening)).rejections).toHaveLength(3)
    expect(await mock.getRejections(exampleIds.engineeringOpening)).toEqual({ rejections: [], byStage: [] })
    await expect(mock.getRejections('missing')).rejects.toBeInstanceOf(ApiError)
  })
})

describe('opening requests', () => {
  const requested = {
    id: '6f9c1e2a-4b3d-4c5e-9f00-1a2b3c4d5e6f',
    slug: 'sdr-junior-ab12',
    status: 'intake',
    title: 'SDR Júnior',
    teamName: null,
    headcount: 1,
    hiringManager: { id: '0b5e2f7c-1d2a-4e3f-8a9b-0c1d2e3f4a5b', name: 'Otavio' },
    requestedBy: { id: '0b5e2f7c-1d2a-4e3f-8a9b-0c1d2e3f4a5b', name: 'Otavio' },
    peoplePartner: null,
    requestText: 'Preciso de mais um SDR júnior no time.',
    questions: [{ id: 'onsite', question: 'Quantos dias no escritório?', options: ['2', '3', '5'] }],
    answers: [],
    draft: null,
    publishedAt: null,
    closedAt: null,
    createdAt: '2026-12-15T15:00:00.000Z',
    funnel: { stages: [], rejected: 0, hired: 0, pendingFeedback: 0, next: { kind: 'awaiting_answers' } },
    can: { approve: false, actAsLeader: true },
  }

  it('posts the request text and reads the opening the server answers with', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ opening: requested }, 201))
    const opening = await createHttpRecruitingClient(fetchFn).requestOpening(
      'Preciso de mais um SDR júnior no time.',
    )
    expect(opening).toMatchObject({
      id: requested.id,
      title: 'SDR Júnior',
      status: 'intake',
      questions: requested.questions,
      answers: [],
      draft: null,
    })
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/recruiting/requests',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ text: 'Preciso de mais um SDR júnior no time.' }),
      }),
    )
  })

  it('passes the refusal of who cannot ask for an opening as a typed error', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ error: 'forbidden' }, 403))
    await expect(
      createHttpRecruitingClient(fetchFn).requestOpening('Quero um estagiário'),
    ).rejects.toMatchObject({
      status: 403,
    })
  })

  it('puts the example request in the drafts with the question of the agent in the decision box', async () => {
    const mock = createMockRecruitingClient({ now: () => now })
    const before = await mock.listOpenings('draft')
    const opening = await mock.requestOpening('  Preciso de mais um SDR júnior no time.  ')
    expect(opening).toMatchObject({
      status: 'intake',
      questions: [{ id: 'workplace', suggestion: { option: 0 } }, { id: 'english' }],
    })
    expect(mock.openingRequests).toEqual(['Preciso de mais um SDR júnior no time.'])
    const after = await mock.listOpenings('draft')
    expect(after.counts.draft).toBe(before.counts.draft + 1)
    expect(after.openings[0]?.id).toBe(opening.id)
    const detail = await mock.getOpening(opening.id)
    expect(detail.status).toBe('draft')
    const [question] = detail.decisions
    expect(question?.title).toBe('A pessoa trabalha de onde?')
    await mock.decide(question?.id as string, '1')
    expect((await mock.getOpening(opening.id)).decisions).toHaveLength(1)
    await expect(mock.requestOpening('oi')).rejects.toMatchObject({ status: 400 })
  })

  it('posts the answers and reads the opening back', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ opening: requested }))
    await createHttpRecruitingClient(fetchFn).answerIntake(requested.id, [
      { questionId: 'onsite', answer: '3' },
    ])
    expect(fetchFn).toHaveBeenCalledWith(
      `/api/recruiting/openings/${requested.id}/answers`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ answers: [{ questionId: 'onsite', answer: '3' }] }),
      }),
    )
  })

  it('reads a request back so the leader answers what is left', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ opening: requested }))
    const back = await createHttpRecruitingClient(fetchFn).getRequestedOpening(requested.id)
    expect(back.id).toBe(requested.id)
    expect(fetchFn).toHaveBeenCalledWith(
      `/api/recruiting/openings/${requested.id}/request`,
      expect.objectContaining({ credentials: 'same-origin' }),
    )
    const mock = createMockRecruitingClient({ now: () => now })
    const asked = await mock.requestOpening('Preciso de mais um SDR júnior no time comercial.')
    expect((await mock.getRequestedOpening(asked.id)).questions).toEqual(asked.questions)
  })

  const sseResponse = (blocks: string[]) =>
    new Response(blocks.join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } })
  const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

  it('asks for a stream and hands over each draft field before the opening lands', async () => {
    const drafted = { ...requested, status: 'awaiting_approval', draft: null }
    const fetchFn = vi.fn(async () =>
      sseResponse([
        sse('draft', { field: 'title', value: 'SDR Pleno' }),
        sse('draft', { field: 'headcount', value: 'two' }),
        sse('draft', { field: 'contract', value: 'clt' }),
        sse('opening', { opening: drafted }),
      ]),
    )
    const seen: unknown[] = []
    const opening = await createHttpRecruitingClient(fetchFn).answerIntake(
      requested.id,
      [{ questionId: 'onsite', answer: '3' }],
      (piece) => seen.push(piece),
    )
    expect(seen).toEqual([
      { field: 'title', value: 'SDR Pleno' },
      { field: 'contract', value: 'clt' },
    ])
    expect(opening.status).toBe('awaiting_approval')
    expect(fetchFn).toHaveBeenCalledWith(
      `/api/recruiting/openings/${requested.id}/answers`,
      expect.objectContaining({ headers: expect.objectContaining({ accept: 'text/event-stream' }) }),
    )
  })

  it('turns a failure at the end of the stream into a typed error', async () => {
    const fetchFn = vi.fn(async () =>
      sseResponse([sse('failure', { status: 503, error: 'agent_unavailable' })]),
    )
    await expect(
      createHttpRecruitingClient(fetchFn).requestOpening('Mais um SDR', () => {}),
    ).rejects.toMatchObject({ status: 503 })
  })

  it('still reads a whole answer when the server does not stream', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ opening: requested }, 201))
    const opening = await createHttpRecruitingClient(fetchFn).requestOpening('Mais um SDR', () => {})
    expect(opening.id).toBe(requested.id)
  })

  it('writes the example draft field by field', async () => {
    const mock = createMockRecruitingClient({ now: () => now })
    const fields: string[] = []
    const opening = await mock.requestOpening('Mais um SDR júnior no Nordeste', (piece) =>
      fields.push(piece.field),
    )
    expect(fields).toEqual(['title', 'teamName'])
    await mock.answerIntake(opening.id, [{ questionId: 'workplace', answer: 'Remoto' }], (piece) =>
      fields.push(piece.field),
    )
    expect(fields).toHaveLength(2)
    await mock.answerIntake(opening.id, [{ questionId: 'english', answer: 'Não pede' }], (piece) =>
      fields.push(piece.field),
    )
    expect(fields.slice(2)).toEqual([
      'title',
      'teamName',
      'headcount',
      'workplace',
      'contract',
      'pay',
      'summary',
    ])
  })

  it('drafts the example opening once every question has an answer', async () => {
    const mock = createMockRecruitingClient({ now: () => now })
    const opening = await mock.requestOpening('Mais um SDR júnior no Nordeste')
    const half = await mock.answerIntake(opening.id, [{ questionId: 'workplace', answer: 'Remoto' }])
    expect(half).toMatchObject({ status: 'intake', draft: null, answers: [{ questionId: 'workplace' }] })
    expect((await mock.getOpening(opening.id)).decisions).toHaveLength(1)
    const done = await mock.answerIntake(opening.id, [{ questionId: 'english', answer: 'Não pede' }])
    expect(done.status).toBe('awaiting_approval')
    expect(done.draft?.pay).toMatchObject({ min: 3900, max: 4700 })
    await expect(
      mock.answerIntake(opening.id, [{ questionId: 'english', answer: 'Fluente' }]),
    ).rejects.toMatchObject({ status: 409 })
    await expect(mock.answerIntake(opening.id, [{ questionId: 'x', answer: 'y' }])).rejects.toMatchObject({
      status: 409,
    })
  })
})
