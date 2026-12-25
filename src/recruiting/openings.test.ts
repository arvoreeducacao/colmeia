import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ModelGatewayError } from '../agents/gateway.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { FlowStore } from '../flows/store.js'
import { slugify, titleSimilarity } from './openings.js'
import { diversityContext } from './prompts.js'
import { candidate, createHarness, type Harness, NOW } from './test-harness.js'

describe('opening helpers', () => {
  it('builds slugs without accents and compares titles by shared words', () => {
    expect(slugify('Analista de Eventos Pleno!')).toBe('analista-de-eventos-pleno')
    expect(slugify('SDR Júnior')).toBe('sdr-junior')
    expect(titleSimilarity('SDR Pleno', 'SDR Júnior')).toBeGreaterThan(0)
    expect(titleSimilarity('Analista Financeiro', 'SDR Júnior')).toBe(0)
  })
})

describe.skipIf(!testDatabaseUrl)('openings from a request', () => {
  let h: Harness
  let openingId = ''

  beforeAll(async () => {
    h = await createHarness()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('keeps the API behind sign-in', async () => {
    expect((await h.app.request('/api/recruiting/openings')).status).toBe(401)
  })

  it('turns a leader request into questions, then into a draft that waits for the people team', async () => {
    expect((await h.call(people.analyst, 'POST', '/requests', { text: 'Quero um estagiário' })).status).toBe(
      403,
    )
    const requested = await h.call(people.manager, 'POST', '/requests', {
      text: 'Preciso de mais um SDR júnior no time, começando em janeiro.',
    })
    expect(requested.status).toBe(201)
    expect(requested.body.opening).toMatchObject({
      status: 'intake',
      title: 'SDR Júnior',
      questions: [
        {
          id: 'onsite',
          field: 'Dias no escritório',
          suggestion: { option: 1, reason: 'as vagas de SDR do ano pedem 3 dias' },
        },
      ],
      hiringManager: { id: people.manager, name: 'Otavio' },
      funnel: { next: { kind: 'awaiting_answers' } },
    })
    expect(requested.body.opening.stages[0]).toEqual({ key: 'screening', name: 'Triagem', owner: 'agent' })
    openingId = requested.body.opening.id
    const resumed = await h.call(people.manager, 'GET', `/openings/${openingId}/request`)
    expect(resumed.body.opening).toMatchObject({
      id: openingId,
      status: 'intake',
      questions: [{ id: 'onsite' }],
    })
    expect((await h.call(people.analyst, 'GET', `/openings/${openingId}/request`)).status).toBe(404)
    expect((await h.call(people.manager, 'POST', '/description-base', { items: [] })).status).toBe(403)
    await h.call(people.peopleTeam, 'POST', '/description-base', {
      items: [
        {
          title: 'SDR Pleno',
          teamName: 'Novos Negócios',
          description: 'Descrição antiga de SDR com metas semanais.',
        },
        { title: 'Analista Financeiro', description: 'Descrição antiga do financeiro, sem relação.' },
      ],
    })
    const answered = await h.call(people.manager, 'POST', `/openings/${openingId}/answers`, {
      answers: [{ questionId: 'onsite', answer: '3, ter a qui' }],
    })
    expect(answered.body.opening).toMatchObject({
      status: 'awaiting_approval',
      draft: { pay: { min: 2000, max: 2600 }, assessment: { maxChars: 600 } },
      funnel: { next: { kind: 'awaiting_approval' } },
    })
    const draftCall = h.gateway.calls.find((c) => c.feature === 'recruiting.opening_draft')
    expect(draftCall?.system).toContain(diversityContext)
    expect(draftCall?.prompt).toContain('Descrição antiga de SDR')
    expect(draftCall?.prompt).not.toContain('Descrição antiga do financeiro')
    expect(draftCall?.prompt).toContain('Quantos dias no escritório? -> 3, ter a qui')
  })

  it('opens only after the people team approves, and a correction becomes context for the redraft', async () => {
    expect(
      (await h.call(people.manager, 'POST', `/openings/${openingId}/decision`, { decision: 'approve' }))
        .status,
    ).toBe(403)
    expect(
      (
        await h.call(people.peopleTeam, 'POST', `/openings/${openingId}/decision`, {
          decision: 'request_changes',
        })
      ).status,
    ).toBe(400)
    const sentBack = await h.call(people.peopleTeam, 'POST', `/openings/${openingId}/decision`, {
      decision: 'request_changes',
      reason: 'Faixa acima do que o time paga hoje',
    })
    expect(sentBack.body.opening).toMatchObject({
      status: 'awaiting_approval',
      draft: { pay: { min: 1800 } },
    })
    const lessons = await new FlowStore(h.pool).listLessons({
      flow: 'recruiting',
      step: 'opening_draft',
      scopeRefs: [`opening:${openingId}`],
    })
    expect(lessons.map((l) => l.lesson)).toEqual(['Faixa acima do que o time paga hoje'])
    expect(await h.recruiting.openingsSource.listPublished()).toEqual([])
    const edited = await h.call(people.peopleTeam, 'PATCH', `/openings/${openingId}/draft`, { headcount: 2 })
    expect(edited.body.opening.headcount).toBe(2)
    const approved = await h.call(people.peopleTeam, 'POST', `/openings/${openingId}/decision`, {
      decision: 'approve',
    })
    expect(approved.body.opening).toMatchObject({
      status: 'open',
      slug: 'sdr-junior',
      peoplePartner: { id: people.peopleTeam },
    })
  })

  it('publishes the opening to the careers page through the port', async () => {
    expect(await h.recruiting.openingsSource.listPublished()).toEqual([
      expect.objectContaining({
        slug: 'sdr-junior',
        title: 'SDR Júnior',
        team: 'Novos Negócios',
        workplace: { mode: 'hybrid', city: 'Rio de Janeiro' },
        pay: { currency: 'BRL', min: 1800, max: 2400, commission: true },
        publishedAt: NOW.toISOString(),
      }),
    ])
    expect((await h.recruiting.openingsSource.getPublished('sdr-junior'))?.summary).toContain('escolas')
    expect(await h.recruiting.openingsSource.getPublished('missing')).toBeUndefined()
  })

  it('shows openings to the people team, the requester and the leaders above, and hides them from others', async () => {
    expect((await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)).status).toBe(200)
    expect((await h.call(people.director, 'GET', `/openings/${openingId}/draft`)).status).toBe(200)
    expect((await h.call(people.peer, 'GET', `/openings/${openingId}/draft`)).status).toBe(404)
    expect((await h.call(people.peer, 'GET', '/flow')).body.stages[0].name).toBe('Triagem')
  })

  it('publishes a corrected text at the same address and keeps the criteria', async () => {
    const path = `/openings/${openingId}/text`
    const before = (await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)).body.opening
    const text = {
      title: '  SDR Júnior Nordeste ',
      summary: 'Você conversa com escolas do Nordeste.',
      responsibilities: ['Marcar a primeira reunião'],
      requirements: ['Gostar de conversar'],
    }
    expect((await h.call(people.manager, 'PUT', path, text)).status).toBe(403)
    expect((await h.call(people.peopleTeam, 'PUT', path, { ...text, summary: ' ' })).status).toBe(400)
    expect((await h.call(people.peopleTeam, 'PUT', path, { ...text, responsibilities: [] })).status).toBe(400)
    expect((await h.call(people.peopleTeam, 'PUT', path, { ...text, profile: {} })).status).toBe(400)
    const saved = await h.call(people.peopleTeam, 'PUT', path, text)
    expect(saved.status).toBe(200)
    expect(saved.body.opening).toMatchObject({
      status: 'open',
      slug: 'sdr-junior',
      title: 'SDR Júnior Nordeste',
    })
    expect(saved.body.opening.draft).toEqual({ ...before.draft, ...text, title: 'SDR Júnior Nordeste' })
    expect(await h.recruiting.openingsSource.getPublished('sdr-junior')).toMatchObject({
      title: 'SDR Júnior Nordeste',
      summary: text.summary,
      responsibilities: text.responsibilities,
      requirements: text.requirements,
    })
  })

  it('closes the opening and takes it off the careers page', async () => {
    expect((await h.call(people.manager, 'POST', `/openings/${openingId}/close`)).status).toBe(403)
    await h.call(people.peopleTeam, 'POST', `/openings/${openingId}/close`)
    expect(await h.recruiting.openingsSource.listPublished()).toEqual([])
    const late = await h.call(people.peopleTeam, 'PUT', `/openings/${openingId}/text`, {
      title: 'SDR',
      summary: 'Texto',
      responsibilities: ['Um'],
      requirements: ['Dois'],
    })
    expect(late.status).toBe(409)
  })

  it('drops a suggestion that points past the options', async () => {
    h.gateway.answer('recruiting.opening_intake', () => ({
      title: 'SDR Júnior',
      teamName: null,
      previousOpeningId: null,
      hiringManagerId: null,
      questions: [
        {
          id: 'english',
          question: 'Pede inglês?',
          options: ['Não', 'Sim'],
          field: 'Inglês',
          suggestion: { option: 4, reason: 'x' },
        },
      ],
    }))
    const response = await h.call(people.manager, 'POST', '/requests', { text: 'Mais um SDR júnior' })
    expect(response.body.opening.questions[0]).toMatchObject({ field: 'Inglês', suggestion: null })
  })

  it('takes the leader the request names when the people team asks on their behalf', async () => {
    h.gateway.answer('recruiting.opening_intake', (call) => ({
      title: 'Analista de Implementação',
      teamName: null,
      previousOpeningId: null,
      hiringManagerId: call.prompt.includes('time do Otavio') ? people.manager : people.peopleTeam,
      questions: [
        {
          id: 'onsite',
          question: 'Quantos dias no escritório?',
          options: ['2', '3'],
          field: 'Dias no escritório',
          suggestion: null,
        },
      ],
    }))
    const intakePrompts = () =>
      h.gateway.calls
        .filter((call) => call.feature === 'recruiting.opening_intake')
        .map((call) => call.prompt)
    const named = await h.call(people.peopleTeam, 'POST', '/requests', {
      text: 'Mais um analista no time do Otavio, remoto.',
    })
    expect(named.status).toBe(201)
    expect(named.body.opening.hiringManager).toEqual(expect.objectContaining({ id: people.manager }))
    expect(named.body.opening.requestedBy).toEqual(expect.objectContaining({ id: people.peopleTeam }))
    expect(intakePrompts().at(-1)).toContain(`${people.manager} | Otavio`)
    expect(intakePrompts().at(-1)).not.toContain(`${people.analyst} | Davi`)
    const unnamed = await h.call(people.peopleTeam, 'POST', '/requests', {
      text: 'Mais um analista, remoto.',
    })
    expect(unnamed.body.opening.hiringManager).toEqual(expect.objectContaining({ id: people.peopleTeam }))
    await h.call(people.manager, 'POST', '/requests', { text: 'Mais um analista no time do Otavio.' })
    expect(intakePrompts().at(-1)).not.toContain('Leaders (id')
    const chosen = await h.call(people.peopleTeam, 'POST', '/requests', {
      text: 'Mais um analista no time do Otavio.',
      hiringManagerId: people.director,
    })
    expect(chosen.body.opening.hiringManager).toEqual(expect.objectContaining({ id: people.director }))
  })

  it('lets the people team swap the leader of a draft for another leader, before it opens', async () => {
    const listed = await h.call(people.peopleTeam, 'GET', '/leaders')
    expect(listed.status).toBe(200)
    expect(listed.body.leaders.map((leader: { id: string }) => leader.id)).toEqual(
      expect.arrayContaining([people.manager, people.director]),
    )
    expect(listed.body.leaders.map((leader: { id: string }) => leader.id)).not.toContain(people.analyst)
    expect((await h.call(people.manager, 'GET', '/leaders')).status).toBe(403)
    const requested = await h.call(people.peopleTeam, 'POST', '/requests', {
      text: 'Mais um analista no time do Otavio.',
      hiringManagerId: people.manager,
    })
    const id = requested.body.opening.id
    const path = `/openings/${id}/manager`
    expect((await h.call(people.manager, 'PUT', path, { managerId: people.director })).status).toBe(403)
    expect((await h.call(people.peopleTeam, 'PUT', path, { managerId: people.analyst })).status).toBe(400)
    const changed = await h.call(people.peopleTeam, 'PUT', path, { managerId: people.director })
    expect(changed.status).toBe(200)
    expect(changed.body.manager).toEqual(expect.objectContaining({ id: people.director }))
    const stored = await h.pool.query('SELECT hiring_manager_id FROM recruiting_openings WHERE id = $1', [id])
    expect(stored.rows[0].hiring_manager_id).toBe(people.director)
    await h.pool.query("UPDATE recruiting_openings SET status = 'open' WHERE id = $1", [id])
    expect((await h.call(people.peopleTeam, 'PUT', path, { managerId: people.manager })).status).toBe(409)
  })

  it('answers 503 when the agent is unavailable, and records the failed step', async () => {
    h.gateway.answer('recruiting.opening_intake', () => {
      throw new ModelGatewayError('refused', 'gateway down')
    })
    const response = await h.call(people.manager, 'POST', '/requests', { text: 'Outra vaga de SDR' })
    expect(response).toEqual({ status: 503, body: { error: 'agent_unavailable' } })
    const { rows } = await h.pool.query<{ error: string }>(
      "SELECT error FROM agent_actions WHERE action = 'opening_intake' AND error IS NOT NULL",
    )
    expect(rows.map((r) => r.error)).toEqual(['gateway down'])
  })
})

describe.skipIf(!testDatabaseUrl)('access to an opening follows who leads today', () => {
  let h: Harness
  let core: CoreStore

  beforeAll(async () => {
    h = await createHarness()
    core = new CoreStore(h.pool, h.vault)
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  const reportsTo = async (id: string, leaderId: string | null) => {
    const person = (await core.getPerson(id)) as Person
    await core.upsertPerson({ ...person, leaderId })
  }

  const applicationStatus = async (as: string, applicationId: string) =>
    (await h.call(as, 'GET', `/applications/${applicationId}`)).status

  it('ends the access of who leads the opening when somebody else leads the team', async () => {
    const opening = await h.openOpening()
    const body = candidate('Rosa Lima', 'rosa@example.com')
    await h.apply(opening.slug, body)
    const applicationId = await h.applicationIdOf(body.email)
    expect(await applicationStatus(people.manager, applicationId)).toBe(200)

    await reportsTo(people.analyst, people.peer)
    expect(await applicationStatus(people.manager, applicationId)).toBe(200)

    const team = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Novos Negócios', parentId: null }
    await core.upsertTeam({ ...team, leadId: people.manager })
    await h.pool.query('UPDATE recruiting_openings SET team_id = $1 WHERE id = $2', [team.id, opening.id])
    expect(await applicationStatus(people.manager, applicationId)).toBe(200)

    await core.upsertTeam({ ...team, leadId: people.peer })
    expect(await applicationStatus(people.manager, applicationId)).toBe(404)
    expect((await h.call(people.manager, 'GET', `/openings/${opening.id}/draft`)).status).toBe(404)
    expect(await applicationStatus(people.peopleTeam, applicationId)).toBe(200)
    expect(await applicationStatus(people.director, applicationId)).toBe(200)

    await reportsTo(people.analyst, people.manager)
    expect(await applicationStatus(people.manager, applicationId)).toBe(200)
  })

  it('ends the access to a closed opening when the person leads nobody', async () => {
    const opening = await h.openOpening()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/close`)
    expect((await h.call(people.manager, 'GET', `/openings/${opening.id}/draft`)).status).toBe(200)
    await reportsTo(people.analyst, people.peer)
    expect((await h.call(people.manager, 'GET', `/openings/${opening.id}/draft`)).status).toBe(404)
    await reportsTo(people.analyst, people.manager)
  })

  it('lets who asked follow the request, and the candidates only while leading the opening', async () => {
    const asked = await h.call(people.director, 'POST', '/requests', {
      text: 'Preciso de um SDR júnior no time do Otavio.',
      hiringManagerId: people.manager,
    })
    const id = asked.body.opening.id as string
    await reportsTo(people.manager, people.ceo)
    expect((await h.call(people.director, 'GET', `/openings/${id}/request`)).status).toBe(200)
    await h.call(people.director, 'POST', `/openings/${id}/answers`, {
      answers: [{ questionId: 'onsite', answer: '3' }],
    })
    expect((await h.call(people.director, 'GET', `/openings/${id}/draft`)).status).toBe(200)
    await h.call(people.peopleTeam, 'POST', `/openings/${id}/decision`, { decision: 'approve' })
    expect((await h.call(people.director, 'GET', `/openings/${id}/draft`)).status).toBe(404)
    await reportsTo(people.manager, people.director)
    expect((await h.call(people.director, 'GET', `/openings/${id}/draft`)).status).toBe(200)
  })
})

describe.skipIf(!testDatabaseUrl)('opening draft as a stream', () => {
  let h: Harness

  beforeAll(async () => {
    h = await createHarness()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  async function streamed(as: string, path: string, body: unknown) {
    const response = await h.app.request(`/api/recruiting${path}`, {
      method: 'POST',
      headers: { cookie: h.cookie(as), 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify(body),
    })
    const text = await response.text()
    const events = text
      .split('\n\n')
      .filter((block) => block.trim())
      .map((block) => {
        const event = /^event: (.+)$/m.exec(block)?.[1] ?? ''
        const data = /^data: (.+)$/m.exec(block)?.[1] ?? 'null'
        return { event, data: JSON.parse(data) }
      })
    return { status: response.status, type: response.headers.get('content-type'), events }
  }

  it('sends each draft field as soon as the AI writes it, then the whole opening', async () => {
    const asked = await streamed(people.manager, '/requests', { text: 'Mais um SDR júnior, em janeiro.' })
    expect(asked.status).toBe(200)
    expect(asked.type).toContain('text/event-stream')
    expect(asked.events.map((e) => e.event)).toEqual(['draft', 'draft', 'opening'])
    expect(asked.events[0]?.data).toEqual({ field: 'title', value: 'SDR Júnior' })
    const id = asked.events.at(-1)?.data.opening.id
    const answered = await streamed(people.manager, `/openings/${id}/answers`, {
      answers: [{ questionId: 'onsite', answer: '3 dias' }],
    })
    const fields = answered.events.filter((e) => e.event === 'draft').map((e) => e.data.field)
    expect(fields).toEqual(['title', 'teamName', 'headcount', 'workplace', 'contract', 'pay', 'summary'])
    expect(answered.events.at(-1)).toMatchObject({
      event: 'opening',
      data: { opening: { status: 'awaiting_approval', draft: { pay: { min: 2000 } } } },
    })
  })

  it('keeps the whole answer for callers that do not ask for a stream', async () => {
    const response = await h.call(people.manager, 'POST', '/requests', { text: 'Outro SDR júnior' })
    expect(response.status).toBe(201)
    expect(response.body.opening.status).toBe('intake')
  })

  it('ends the stream with the failure when the AI is down', async () => {
    h.gateway.answer('recruiting.opening_intake', () => {
      throw new ModelGatewayError('refused', 'gateway down')
    })
    const failed = await streamed(people.manager, '/requests', { text: 'Mais um SDR' })
    expect(failed.events).toEqual([{ event: 'failure', data: { status: 503, error: 'agent_unavailable' } }])
  })

  it('answers wrong input before the stream starts', async () => {
    const response = await h.app.request('/api/recruiting/requests', {
      method: 'POST',
      headers: {
        cookie: h.cookie(people.manager),
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify({ text: '' }),
    })
    expect(response.status).toBe(400)
  })
})
