import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway, type FakeGateway } from '../agents/fake-gateway.js'
import { ModelGatewayError } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { FlowStore } from '../flows/store.js'
import { createApp } from '../server/app.js'
import { recruitingAnswers } from './fixtures.js'
import { createRecruitingModule, type RecruitingModule } from './index.js'
import { createFakeCalendar, createFakeMessenger } from './ports.js'
import { diversityContext } from './prompts.js'

const NOW = new Date('2026-12-16T13:00:00Z')

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
}

const person = (id: string, name: string, leaderId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: null,
  endDate: null,
})

describe.skipIf(!testDatabaseUrl)('recruiting through the API', () => {
  let pool: Pool
  let close: () => Promise<void>
  let gateway: FakeGateway
  let messenger: ReturnType<typeof createFakeMessenger>
  let calendar: ReturnType<typeof createFakeCalendar>
  let recruiting: RecruitingModule
  let app: ReturnType<typeof createApp>
  const cookies = new Map<string, string>()

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const core = new CoreStore(pool)
    const sessions = new SessionStore(pool, () => NOW.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.director, 'Bruno', people.ceo))
    await core.upsertPerson(person(people.manager, 'Otavio', people.director))
    await core.upsertPerson(person(people.analyst, 'Davi', people.manager))
    await core.upsertPerson(person(people.peer, 'Eva', people.ceo))
    await core.upsertPerson(person(people.peopleTeam, 'Thaliny', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    for (const id of [people.director, people.manager, people.analyst, people.peer, people.peopleTeam]) {
      cookies.set(id, `enxame_session=${(await sessions.create(id)).token}`)
    }
    gateway = createFakeGateway(recruitingAnswers)
    messenger = createFakeMessenger()
    calendar = createFakeCalendar({
      [people.peopleTeam]: [{ start: '2026-12-16T15:00:00Z', end: '2026-12-16T21:00:00Z' }],
    })
    recruiting = createRecruitingModule({
      pool,
      core,
      gateway,
      messenger,
      calendar,
      now: () => NOW,
      screenOnApply: false,
    })
    app = createApp({ config, core, sessions, recruiting })
  })

  afterAll(async () => {
    await close()
  })

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(`/api/recruiting${path}`, {
      method,
      headers: { cookie: cookies.get(as) as string, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  const apply = (slug: string, body: Record<string, unknown>) =>
    app.request(`/public/recruiting/openings/${slug}/applications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  let openingId = ''
  let slug = ''
  const applicationIds: Record<string, string> = {}

  it('keeps the API behind sign-in', async () => {
    expect((await app.request('/api/recruiting/openings')).status).toBe(401)
  })

  it('turns a leader request into questions, then into a draft that waits for the people team', async () => {
    expect((await call(people.analyst, 'POST', '/requests', { text: 'Quero um estagiário' })).status).toBe(
      403,
    )
    const requested = await call(people.manager, 'POST', '/requests', {
      text: 'Preciso de mais um SDR júnior no time, começando em janeiro.',
    })
    expect(requested.status).toBe(201)
    expect(requested.body.opening).toMatchObject({
      status: 'intake',
      title: 'SDR Júnior',
      questions: [{ id: 'onsite' }],
      hiringManager: { id: people.manager, name: 'Otavio' },
      funnel: { next: { kind: 'awaiting_answers' } },
    })
    openingId = requested.body.opening.id
    await call(people.peopleTeam, 'POST', '/description-base', {
      items: [
        {
          title: 'SDR Pleno',
          teamName: 'Novos Negócios',
          description: 'Descrição antiga de SDR com metas semanais.',
        },
        { title: 'Analista Financeiro', description: 'Descrição antiga do financeiro, sem relação.' },
      ],
    })
    const answered = await call(people.manager, 'POST', `/openings/${openingId}/answers`, {
      answers: [{ questionId: 'onsite', answer: '3, ter a qui' }],
    })
    expect(answered.body.opening).toMatchObject({
      status: 'awaiting_approval',
      draft: { pay: { min: 2000, max: 2600 }, assessment: { maxChars: 600 } },
    })
    const draftCall = gateway.calls.find((c) => c.feature === 'recruiting.opening_draft')
    expect(draftCall?.system).toContain(diversityContext)
    expect(draftCall?.prompt).toContain('Descrição antiga de SDR')
    expect(draftCall?.prompt).not.toContain('Descrição antiga do financeiro')
    expect(draftCall?.prompt).toContain('Quantos dias no escritório? -> 3, ter a qui')
  })

  it('opens only after the people team approves, and a correction becomes context for the redraft', async () => {
    expect(
      (await call(people.manager, 'POST', `/openings/${openingId}/decision`, { decision: 'approve' })).status,
    ).toBe(403)
    const sentBack = await call(people.peopleTeam, 'POST', `/openings/${openingId}/decision`, {
      decision: 'request_changes',
      reason: 'Faixa acima do que o time paga hoje',
    })
    expect(sentBack.body.opening).toMatchObject({
      status: 'awaiting_approval',
      draft: { pay: { min: 1800 } },
    })
    const lessons = await new FlowStore(pool).listLessons({
      flow: 'recruiting',
      step: 'opening_draft',
      scopeRefs: [`opening:${openingId}`],
    })
    expect(lessons.map((l) => l.lesson)).toEqual(['Faixa acima do que o time paga hoje'])
    expect(await recruiting.openings.listPublished()).toEqual([])
    const approved = await call(people.peopleTeam, 'POST', `/openings/${openingId}/decision`, {
      decision: 'approve',
    })
    expect(approved.body.opening).toMatchObject({
      status: 'open',
      slug: 'sdr-junior',
      peoplePartner: { id: people.peopleTeam },
    })
    slug = approved.body.opening.slug
  })

  it('publishes the opening to the careers page through the port', async () => {
    const published = await recruiting.openings.listPublished()
    expect(published).toEqual([
      expect.objectContaining({
        slug: 'sdr-junior',
        title: 'SDR Júnior',
        team: 'Novos Negócios',
        workplace: { mode: 'hybrid', city: 'Rio de Janeiro' },
        pay: { currency: 'BRL', min: 1800, max: 2400, commission: true },
        publishedAt: NOW.toISOString(),
      }),
    ])
    expect((await recruiting.openings.getPublished('sdr-junior'))?.summary).toContain('escolas')
    expect(await recruiting.openings.getPublished('missing')).toBeUndefined()
  })

  it('shows the AI assessment and takes applications without sign-in', async () => {
    const assessment = await app.request(`/public/recruiting/openings/${slug}/assessment`)
    expect(await assessment.json()).toMatchObject({ maxChars: 600, timeLimitMinutes: 20 })
    const base = {
      resumeText: 'Atendimento por WhatsApp numa loja por dois anos.',
      phone: '+55 21 99999-0000',
    }
    const candidates = {
      strong: {
        ...base,
        name: 'Camila Souza',
        email: 'camila@example.com',
        assessmentAnswer: 'Entendo! Posso ligar na terça?',
      },
      far: {
        ...base,
        name: 'Rui Lima',
        email: 'rui@example.com',
        resumeText: 'Vendedor, mora em Manaus.',
        assessmentAnswer: 'Oi',
      },
      weak: {
        ...base,
        name: 'Iara Dias',
        email: 'iara@example.com',
        assessmentAnswer: 'Uma resposta genérica.',
      },
    }
    for (const [key, body] of Object.entries(candidates)) {
      expect((await apply(slug, body)).status).toBe(202)
      const { rows } = await pool.query<{ id: string }>(
        `SELECT a.id FROM recruiting_applications a JOIN recruiting_candidates c ON c.id = a.candidate_id WHERE c.email = $1`,
        [body.email],
      )
      applicationIds[key] = rows[0]?.id as string
    }
    expect((await apply(slug, candidates.strong)).status).toBe(202)
    expect(
      (await apply(slug, { ...candidates.strong, email: 'x@example.com', assessmentAnswer: 'a'.repeat(601) }))
        .status,
    ).toBe(400)
    expect((await apply('missing', candidates.strong)).status).toBe(404)
  })

  it('screens each application with a score and a reason, and starts the conversation with who passes', async () => {
    expect(await recruiting.service.screenPending()).toBe(3)
    const list = await call(people.manager, 'GET', `/openings/${openingId}/applications`)
    const byName = Object.fromEntries(
      list.body.applications.map((a: { candidate: { name: string } }) => [a.candidate.name, a]),
    )
    expect(byName['Camila Souza']).toMatchObject({ status: 'active', stage: 'conversation', score: 8.5 })
    expect(byName['Rui Lima']).toMatchObject({
      status: 'rejected',
      rejectedStage: 'screening',
      rejectedByAgent: true,
      rejectionReason: 'Mora fora do Rio e a vaga pede três dias no escritório.',
      feedbackStatus: 'pending',
    })
    expect(byName['Iara Dias']).toMatchObject({ status: 'rejected', rejectedStage: 'assessment', score: 4.5 })
    expect(byName['Iara Dias'].rejectionReason).toContain('abaixo de 7')
    expect(messenger.sent).toEqual([
      expect.objectContaining({ channel: 'whatsapp', to: '+55 21 99999-0000' }),
    ])
    const screeningPrompt = gateway.calls.filter((c) => c.feature === 'recruiting.screening')[0]?.prompt ?? ''
    expect(screeningPrompt).not.toContain('camila@example.com')
    expect(screeningPrompt).not.toContain('Camila Souza')
  })

  it('feeds rejection reasons and people corrections into the next screening of the same opening', async () => {
    expect(
      (
        await call(people.manager, 'POST', `/applications/${applicationIds.far}/restore`, {
          stage: 'conversation',
          reason: 'Quero de volta',
        })
      ).status,
    ).toBe(403)
    await call(people.peopleTeam, 'POST', `/applications/${applicationIds.far}/restore`, {
      stage: 'conversation',
      reason: 'Vai se mudar para o Rio em janeiro',
    })
    expect(
      (
        await apply(slug, {
          name: 'Leo Reis',
          email: 'leo@example.com',
          resumeText: 'SDR por um ano.',
          assessmentAnswer: 'Ok, ligo na terça.',
        })
      ).status,
    ).toBe(202)
    await recruiting.service.screenPending()
    const last = gateway.calls.filter((c) => c.feature === 'recruiting.screening').at(-1)?.prompt ?? ''
    expect(last).toContain('the agent rejected at assessment')
    expect(last).toContain('Vai se mudar para o Rio em janeiro')
  })

  it('lists openings with the funnel per stage and the next human decision', async () => {
    const list = await call(people.peopleTeam, 'GET', '/openings')
    const funnel = list.body.openings[0].funnel
    expect(funnel.stages.map((s: { key: string; active: number }) => [s.key, s.active])).toEqual([
      ['screening', 0],
      ['assessment', 0],
      ['conversation', 3],
      ['people_interview', 0],
      ['leader_interview', 0],
      ['offer', 0],
    ])
    expect(funnel).toMatchObject({
      rejected: 1,
      pendingFeedback: 1,
      next: { kind: 'feedback_pending', count: 1 },
    })
    expect((await call(people.peer, 'GET', '/openings')).body.openings).toEqual([])
    expect((await call(people.director, 'GET', '/openings')).body.openings).toHaveLength(1)
    expect((await call(people.peer, 'GET', `/openings/${openingId}`)).status).toBe(404)
  })

  it('lets the agent talk to the candidate and book the interview crossing the agendas', async () => {
    const id = applicationIds.strong as string
    await call(people.peopleTeam, 'POST', `/applications/${id}/messages/inbound`, {
      channel: 'whatsapp',
      body: 'Topo a faixa e posso de terça a quinta.',
    })
    const page = await call(people.manager, 'GET', `/applications/${id}`)
    expect(page.body.application).toMatchObject({ stage: 'people_interview', score: 8.5 })
    expect(page.body.interviews).toEqual([
      expect.objectContaining({
        stage: 'people_interview',
        startsAt: '2026-12-17T12:00:00.000Z',
        interviewerIds: [people.peopleTeam],
      }),
    ])
    expect(calendar.events[0]).toMatchObject({
      guestEmails: ['camila@example.com'],
      attendeePersonIds: [people.peopleTeam],
    })
    expect(page.body.messages.map((m: { direction: string }) => m.direction)).toEqual([
      'outbound',
      'inbound',
      'outbound',
      'outbound',
    ])
    expect(page.body.messages.at(-1).body).toContain('17/12 às 09h')
    expect(page.body.events.map((e: { type: string }) => e.type)).toEqual([
      'applied',
      'screened',
      'moved',
      'interview_scheduled',
    ])
  })

  it('moves the funnel only for who owns the stage, and the offer needs the people team', async () => {
    const id = applicationIds.strong as string
    expect(
      (await call(people.manager, 'POST', `/applications/${id}/move`, { stage: 'leader_interview' })).status,
    ).toBe(403)
    expect(
      (
        await call(people.peopleTeam, 'POST', `/applications/${id}/move`, {
          stage: 'leader_interview',
          note: 'Foi bem na dinâmica',
        })
      ).body.application.stage,
    ).toBe('leader_interview')
    const slots = await call(people.manager, 'GET', `/applications/${id}/slots`)
    expect(slots.body.interviewers).toEqual([people.manager])
    const booked = await call(people.manager, 'POST', `/applications/${id}/interviews`, {
      startsAt: slots.body.slots[1].startsAt,
    })
    expect(booked.status).toBe(201)
    expect(booked.body.interview.startsAt).toBe(slots.body.slots[1].startsAt)
    expect((await call(people.manager, 'POST', `/applications/${id}/move`, { stage: 'offer' })).status).toBe(
      403,
    )
    expect(
      (await call(people.peopleTeam, 'POST', `/applications/${id}/move`, { stage: 'offer' })).status,
    ).toBe(200)
    expect((await call(people.peopleTeam, 'POST', `/applications/${id}/hire`)).body.application.status).toBe(
      'hired',
    )
  })

  it('rejects with a reason, writes the feedback and sends it in a batch the people team approves', async () => {
    const leo = (
      await call(people.peopleTeam, 'GET', `/openings/${openingId}/applications?status=active`)
    ).body.applications.find((a: { candidate: { name: string } }) => a.candidate.name === 'Leo Reis')
    const rejected = await call(people.peopleTeam, 'POST', `/applications/${leo.id}/reject`, {
      reason: 'Prefere vaga só remota',
    })
    expect(rejected.body.application.status).toBe('rejected')
    const pending = await call(
      people.peopleTeam,
      'GET',
      `/openings/${openingId}/applications?feedback=pending`,
    )
    const ids = pending.body.applications.map((a: { id: string }) => a.id)
    expect(ids).toHaveLength(2)
    expect(
      (await call(people.manager, 'POST', `/openings/${openingId}/feedback/send`, { applicationIds: ids }))
        .status,
    ).toBe(403)
    const before = messenger.sent.length
    expect(
      (await call(people.peopleTeam, 'POST', `/openings/${openingId}/feedback/send`, { applicationIds: ids }))
        .body,
    ).toEqual({ sent: 2 })
    expect(messenger.sent.slice(before).map((m) => m.channel)).toEqual(['email', 'email'])
    expect(messenger.sent.slice(before).map((m) => m.body)).toContain(
      'Obrigado pela conversa. Seguimos com outras pessoas nesta vaga.',
    )
  })

  it('answers 503 when the agent is unavailable, and records the failed step', async () => {
    gateway.answer('recruiting.opening_intake', () => {
      throw new ModelGatewayError('refused', 'gateway down')
    })
    const response = await call(people.manager, 'POST', '/requests', { text: 'Outra vaga de SDR' })
    expect(response).toEqual({ status: 503, body: { error: 'agent_unavailable' } })
    const { rows } = await pool.query<{ error: string }>(
      "SELECT error FROM agent_actions WHERE action = 'opening_intake' AND error IS NOT NULL",
    )
    expect(rows.map((r) => r.error)).toEqual(['gateway down'])
  })
})
