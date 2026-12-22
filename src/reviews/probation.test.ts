import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { ModelGatewayError } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { createConversationsModule } from '../conversations/index.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import type { HiringEvidence } from '../recruiting/evidence.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import type { SlackRequestHandler } from '../slack/door.js'
import { SlackThreads } from '../slack/threads.js'
import { createReviewsModule, type ReviewsModule } from './index.js'
import { schedule } from './probation/model.js'
import { probationText } from './probation/slack.js'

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
  roleGrants: {},
}

const person = (id: string, name: string, leaderId: string | null, extra: Partial<Person> = {}): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2025-01-06',
  endDate: null,
  ...extra,
})

const applicationId = '00000000-0000-4000-8000-0000000000a1'

const hiring: HiringEvidence = {
  applicationId,
  openingTitle: 'SDR',
  screening: {
    score: 8.2,
    summary: 'Boa leitura do problema do cliente.',
    criteria: [{ criterion: 'Argumentação', met: true, note: 'Contornou a objeção de preço.' }],
  },
  trials: [
    {
      kind: 'sales_call',
      stage: 'call',
      score: 8.7,
      summary: 'Ligação simulada segura.',
      criteria: [{ label: 'Abertura', score: 9 }],
      at: '2026-12-01T12:00:00.000Z',
    },
  ],
}

const viewerOf = (personId: string, ...roles: Viewer['roles'][number][]): Viewer => ({
  personId,
  roles: ['employee', ...roles],
})

describe.skipIf(!testDatabaseUrl)('probation check-ins', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let app: ReturnType<typeof createApp>
  let reviews: ReviewsModule
  let handler: SlackRequestHandler
  let threads: SlackThreads
  let clock = new Date('2027-01-20T15:00:00Z')
  let sessions: SessionStore
  const gateway = createFakeGateway()
  const sent: { userId: string; text: string; channel: string; ts: string }[] = []
  let periodId = ''

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        cookie: `colmeia_session=${(await sessions.create(as)).token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  const sentTo = (name: string) => sent.filter((message) => message.userId === `U-${name}@example.com`)
  const threadOf = async (name: string) => {
    const last = sentTo(name).at(-1)
    if (!last) throw new Error(`nothing sent to ${name}`)
    const thread = await threads.byThread(last.channel, last.ts)
    if (!thread) throw new Error(`no thread for ${name}`)
    return thread.subjectRef
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.director, 'Diana', people.ceo))
    await core.upsertPerson(person(people.manager, 'Marcos', people.director))
    await core.upsertPerson(
      person(people.analyst, 'Bruna', people.manager, { status: 'onboarding', startDate: '2027-01-04' }),
    )
    await core.upsertPerson(person(people.peer, 'Caio', people.manager, { startDate: '2027-01-11' }))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    await core.upsertPerson(person(people.admin, 'Otto', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.admin, 'admin')
    const conversations = createConversationsModule({
      pool,
      core,
      vault,
      gateway,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    threads = new SlackThreads(pool)
    reviews = createReviewsModule({
      pool,
      core,
      vault,
      gateway,
      hiring: {
        applicationOf: async (personId) => (personId === people.analyst ? applicationId : null),
        evidence: async (id) => (id === applicationId ? hiring : undefined),
        partnerOf: async (id) => (id === applicationId ? people.peopleTeam : null),
      },
      interviews: async (viewer) =>
        viewer.roles.includes('people_team')
          ? {
              openingId: '00000000-0000-4000-8000-0000000000b1',
              interviews: [
                {
                  id: 'interview',
                  stage: 'Entrevista',
                  at: '2026-12-02T12:00:00.000Z',
                  met: 1,
                  total: 2,
                  suggestion: 'advance',
                  strengths: ['Clareza'],
                  toWatch: [],
                },
              ],
            }
          : null,
      activity: conversations.service,
      slack: {
        direct: {
          userByEmail: async (email) => `U-${email}`,
          direct: async (userId, message) => {
            const posted = { userId, text: message.text, channel: `D-${userId}`, ts: String(sent.length + 1) }
            sent.push(posted)
            return { channel: posted.channel, ts: posted.ts }
          },
        },
        threads,
      },
      baseUrl: config.baseUrl,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    reviews.listen(core.events)
    handler = reviews.slackHandler()
    app = createApp({ config, core, sessions, conversations, reviews })
    await conversations.service.writeNote(viewerOf(people.peopleTeam, 'people_team'), {
      personId: people.analyst,
      heldWith: null,
      heldOn: '2027-01-15',
      kind: 'conversation',
      text: 'Aprende rápido e pede regra clara.',
    })
  })

  afterAll(async () => {
    reviews.probation.stopTicker()
    await close()
  })

  it('keeps the questions of the 90 days in two parts, only for the people team', async () => {
    const path = '/api/reviews/probation/questions'
    const person = { respondent: 'person', questions: ['O que falta aprender?', 'O que mudou?'] }
    const leader = { respondent: 'leader', questions: ['A pessoa fica?'] }
    expect((await call(people.admin, 'GET', path)).status).toBe(403)
    expect((await call(people.manager, 'PUT', path, person)).status).toBe(403)
    expect((await call(people.manager, 'PUT', `${path}/draft`, person)).status).toBe(403)
    expect((await call(people.admin, 'PUT', `${path}/draft`, person)).status).toBe(403)
    expect((await call(people.manager, 'DELETE', `${path}/leader`)).status).toBe(403)

    const first = (await call(people.peopleTeam, 'GET', path)).body
    for (const part of [first.person, first.leader]) {
      expect(part).toMatchObject({ questions: [], approvedAt: null, draft: { suggested: true } })
      expect(part.draft.questions.length).toBeGreaterThan(0)
    }

    const saved = (await call(people.peopleTeam, 'PUT', `${path}/draft`, leader)).body
    expect(saved.leader).toEqual({
      questions: [],
      approvedAt: null,
      draft: { questions: leader.questions, suggested: false },
    })
    expect(saved.person).toEqual(first.person)
    expect((await call(people.peopleTeam, 'PUT', path, { ...person, questions: ['?'] })).status).toBe(400)

    const approved = (await call(people.peopleTeam, 'PUT', path, person)).body
    expect(approved.person).toEqual({
      questions: person.questions,
      approvedAt: expect.any(String),
      draft: null,
    })
    expect(approved.leader).toEqual(saved.leader)
    expect(await reviews.probation.askedQuestions()).toEqual({ person: person.questions, leader: [] })

    const again = { respondent: 'person', questions: ['Outra pergunta'] }
    expect((await call(people.peopleTeam, 'PUT', `${path}/draft`, again)).body.person).toEqual({
      questions: person.questions,
      approvedAt: approved.person.approvedAt,
      draft: { questions: again.questions, suggested: false },
    })

    expect((await call(people.peopleTeam, 'PUT', path, leader)).body.leader.questions).toEqual(
      leader.questions,
    )
    const removed = (await call(people.peopleTeam, 'DELETE', `${path}/leader`)).body
    expect(removed.leader).toEqual(first.leader)
    expect(removed.person.questions).toEqual(person.questions)
    expect(await reviews.probation.askedQuestions()).toEqual({ person: person.questions, leader: [] })
  })

  it('says who reads before the first question', () => {
    for (const hasLeader of [true, false]) {
      const text = probationText.askPerson('Bruna', 90, hasLeader)
      expect(text.indexOf('tudo o que você escrever nesta conversa')).toBeGreaterThan(0)
      expect(text.indexOf('tudo o que você escrever nesta conversa')).toBeLessThan(text.indexOf('?'))
    }
  })

  it('schedules the checkpoints at 45 and 90 days, asking ten days before each', () => {
    expect(schedule('2027-01-04', [45, 90], '2027-01-20')).toEqual([
      { day: 45, askOn: '2027-02-07', readOn: '2027-02-12', dueOn: '2027-02-17', status: 'scheduled' },
      { day: 90, askOn: '2027-03-24', readOn: '2027-03-29', dueOn: '2027-04-03', status: 'scheduled' },
    ])
    expect(schedule('2027-01-04', [45, 90], '2027-02-20')[0]?.status).toBe('missed')
  })

  it('opens the probation when the admission completes', async () => {
    await core.appendEvent({
      personId: people.analyst,
      type: 'admission_completed',
      occurredAt: clock.toISOString(),
      source: 'admission',
      tier: 'general',
      summary: 'Admissão concluída',
      ref: null,
    })
    for (let attempt = 0; attempt < 50 && !periodId; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      const listed = await call(people.peopleTeam, 'GET', '/api/reviews/probation')
      periodId = listed.body[0]?.id ?? ''
    }
    const listed = await call(people.peopleTeam, 'GET', '/api/reviews/probation')
    expect(listed.body).toHaveLength(1)
    expect(listed.body[0]).toMatchObject({
      person: { id: people.analyst, name: 'Bruna' },
      leader: { id: people.manager },
      startDate: '2027-01-04',
      day: 17,
      lastDay: 90,
      endsOn: '2027-04-03',
      status: 'open',
      current: { day: 45, dueOn: '2027-02-17', status: 'scheduled' },
      risk: null,
      waitingDecision: false,
    })
  })

  it('shows the probation to leaders above and the people team, never to the person or a peer', async () => {
    for (const id of [people.manager, people.director, people.peopleTeam]) {
      expect((await call(id, 'GET', `/api/reviews/probation/${periodId}`)).status).toBe(200)
      expect((await call(id, 'GET', '/api/reviews/probation')).body).toHaveLength(1)
    }
    for (const id of [people.analyst, people.peer, people.admin]) {
      expect((await call(id, 'GET', `/api/reviews/probation/${periodId}`)).status).toBe(403)
      expect((await call(id, 'GET', '/api/reviews/probation')).body).toEqual([])
    }
    const inTeam = '/api/reviews/probation?status=open&scope=team'
    for (const id of [people.manager, people.director])
      expect((await call(id, 'GET', inTeam)).body).toHaveLength(1)
    for (const id of [people.peopleTeam, people.analyst, people.peer])
      expect((await call(id, 'GET', inTeam)).body).toEqual([])
    const { rows } = await pool.query(
      "SELECT viewer_id FROM read_audit WHERE field = 'probation_reading' AND allowed = false",
    )
    expect(rows.map((row) => row.viewer_id).sort()).toEqual(
      [people.analyst, people.peer, people.admin].sort(),
    )
  })

  it('asks each one in Slack ten days before the 45 days, only after their own approval', async () => {
    await reviews.probation.tick()
    expect(sent).toHaveLength(0)
    clock = new Date('2027-02-07T12:00:00Z')
    const path = '/api/reviews/probation'
    await pool.query('DELETE FROM probation_question_parts')
    await reviews.probation.tick()
    await reviews.probation.tick()
    expect(sent).toHaveLength(0)
    expect((await call(people.peopleTeam, 'GET', path)).body[0].current).toMatchObject({
      status: 'asking',
      held: true,
    })
    const held = (await call(people.manager, 'GET', `${path}/${periodId}`)).body
    expect(held.checkpoints.map((checkpoint: { held: boolean }) => checkpoint.held)).toEqual([true, true])
    expect(held.checkpoints[0].checkins).toMatchObject([{ respondent: 'person', askedAt: null }])
    expect(
      (await reviews.probation.datesOf([people.analyst]))
        .get(people.analyst)
        ?.conversations.map((item) => item.held),
    ).toEqual([true, true])
    const { person } = await reviews.probation.askedQuestions()
    await call(people.peopleTeam, 'PUT', `${path}/questions`, { respondent: 'person', questions: person })
    expect((await call(people.peopleTeam, 'GET', path)).body[0].current.held).toBe(false)
    await reviews.probation.tick()
    expect(sentTo('bruna')[0]?.text).toContain('Você está chegando aos 45 dias')
    expect(sentTo('bruna')[0]?.text).toContain('A sua liderança e o time de Gente leem')
    await reviews.probation.tick()
    expect(sentTo('marcos')).toHaveLength(0)
    expect(
      (await call(people.manager, 'GET', `${path}/${periodId}`)).body.checkpoints[0].checkins,
    ).toHaveLength(1)

    await call(people.peopleTeam, 'PUT', `${path}/questions`, {
      respondent: 'leader',
      questions: ['A pessoa fica?'],
    })
    await reviews.probation.tick()
    expect(sentTo('marcos')[0]?.text).toContain('Bruna chega aos 45 dias de experiência em 17/2')
    expect(sentTo('marcos')[0]?.text).toContain('Bruna não lê')
    expect(sentTo('bruna')[0]?.text).not.toContain('O que falta aprender?')
    await reviews.probation.tick()
    expect(sent).toHaveLength(2)
  })

  it('takes the answers from the Slack threads', async () => {
    const bruna = await threadOf('bruna')
    const marcos = await threadOf('marcos')
    expect(await handler.awaitingReply(bruna)).toBe(true)
    const first = await handler.reply(
      viewerOf(people.analyst),
      bruna,
      'Gosto do time, mas não entendi como a meta é contada.',
    )
    expect(first.messages[0]?.text).toBe('Obrigado! Levo isso para a conversa dos 45 dias.')
    expect(await handler.awaitingReply(bruna)).toBe(false)
    const again = await handler.reply(viewerOf(people.analyst), bruna, 'E queria mais tempo com a liderança.')
    expect(again.messages[0]?.text).toBe('Anotei também.')
    const wrong = await handler.reply(viewerOf(people.peer), bruna, 'Oi')
    expect(wrong.messages[0]?.text).toBe('Esta conversa é com outra pessoa.')
    await handler.reply(
      viewerOf(people.manager),
      marcos,
      'Ritmo abaixo da meta: 31 ligações por dia, a meta é 45.',
    )
    const { rows } = await pool.query('SELECT answer FROM probation_checkins')
    for (const row of rows) expect(row.answer).toMatch(/^enx1\./)
  })

  it('reads the checkpoint with the hiring evidence once both answered and calls the people team on risk', async () => {
    gateway.answer('probation_reading', {
      rows: [
        {
          topic: 'Ligação',
          atHiring: '8,7 na ligação simulada',
          today: '31 ligações por dia, meta de 45',
          signal: 'watch',
        },
        {
          topic: 'Meta',
          atHiring: null,
          today: 'Disse que não entendeu como a meta é contada',
          signal: 'risk',
        },
      ],
      risk: true,
      riskReason: 'Ritmo abaixo da meta sem entender a regra.',
      suggestion: '1:1 a três, com a regra da meta na mesa',
      summary: 'Entrou forte na ligação e hoje está abaixo da meta.',
    })
    await reviews.probation.tick()
    const prompt = String(gateway.calls.at(-1)?.prompt)
    expect(String(gateway.calls.at(-1)?.system)).toContain(
      'never recommend, hint or conclude that the person should be confirmed, kept, extended, dismissed or let go',
    )
    expect(prompt).toContain('Screening score 8.2 of 10')
    expect(prompt).toContain('Trial sales_call (call), score 8.7 of 10')
    expect(prompt).toContain('não entendi como a meta é contada')
    expect(prompt).toContain('E queria mais tempo com a liderança.')
    expect(prompt).toContain('31 ligações por dia')
    expect(prompt).toContain('Aprende rápido e pede regra clara.')
    expect(prompt).not.toContain('Bruna')
    expect(prompt).not.toContain('Marcos')
    expect(sentTo('lia')).toHaveLength(1)
    expect(sentTo('lia')[0]?.text).toBe(
      `A leitura dos 45 dias de Bruna aponta risco. Combine o próximo passo com Marcos: <${config.baseUrl}/people/${people.analyst}|abrir na Colmeia>.`,
    )
    const { rows } = await pool.query('SELECT reading, status FROM probation_checkpoints WHERE day = 45')
    expect(rows[0]?.status).toBe('ready')
    expect(rows[0]?.reading).toMatch(/^enx1\./)
    const { rows: actions } = await pool.query(
      "SELECT input, output FROM agent_actions WHERE agent = 'probation' ORDER BY occurred_at DESC LIMIT 1",
    )
    expect(JSON.stringify(actions[0])).not.toContain('risk')
  })

  it('tells the leader in the thread that the reading is ready, and nothing to the person', async () => {
    expect(await handler.update(await threadOf('marcos'), 'answered')).toEqual({
      status: 'ready',
      messages: [
        {
          text: `A leitura dos 45 dias de Bruna está pronta, com a seleção lado a lado. Decida até 17/2: <${config.baseUrl}/people/${people.analyst}|abrir na Colmeia>.`,
        },
      ],
    })
    expect(await handler.update(await threadOf('marcos'), 'ready')).toBeNull()
    expect(await handler.update(await threadOf('bruna'), 'answered')).toBeNull()
  })

  it('compares hiring and probation for leaders and the people team, and records who was refused', async () => {
    const path = `/api/reviews/comparison/${people.analyst}`
    for (const id of [people.manager, people.director, people.peopleTeam]) {
      const { status, body } = await call(id, 'GET', path)
      expect(status).toBe(200)
      expect(body.probation).toMatchObject({ day: 45, reading: { risk: true } })
      expect(body.performance).toBeNull()
      expect(body.hiring.openingTitle).toBe('SDR')
    }
    expect((await call(people.peopleTeam, 'GET', path)).body.hiring.interviews).toHaveLength(1)
    expect((await call(people.manager, 'GET', path)).body.hiring).toMatchObject({
      openingId: null,
      interviews: null,
    })
    for (const id of [people.analyst, people.peer, people.admin])
      expect((await call(id, 'GET', path)).status).toBe(403)
    expect((await call(people.peopleTeam, 'GET', '/api/reviews/comparison/nope')).status).toBe(404)
    const { rows } = await pool.query(
      "SELECT DISTINCT viewer_id, allowed FROM read_audit WHERE purpose = 'hiring_comparison'",
    )
    expect(rows.filter((row) => row.allowed)).toHaveLength(3)
    expect(rows.filter((row) => !row.allowed)).toHaveLength(3)
  })

  it('puts the hiring evidence beside the reading for the leader', async () => {
    const { status, body } = await call(people.manager, 'GET', `/api/reviews/probation/${periodId}`)
    expect(status).toBe(200)
    expect(body).toMatchObject({
      risk: true,
      waitingDecision: true,
      overdue: false,
      canDecide: true,
      canCancel: false,
      partner: { id: people.peopleTeam },
      hiring: {
        openingTitle: 'SDR',
        screening: { score: 8.2 },
        trials: [{ kind: 'sales_call', score: 8.7 }],
      },
      activity: { oneOnOnes: 0, lastOneOnOneAt: null, feedbacksReceived: 0 },
    })
    const [day45, day90] = body.checkpoints
    expect(day45).toMatchObject({
      day: 45,
      status: 'ready',
      reading: { risk: true, suggestion: '1:1 a três, com a regra da meta na mesa' },
      decision: null,
    })
    expect(day45.checkins.map((checkin: { respondent: string }) => checkin.respondent)).toEqual([
      'person',
      'leader',
    ])
    expect(day45.checkins[0].answer).toContain('não entendi como a meta é contada')
    expect(day90).toMatchObject({ day: 90, status: 'scheduled', reading: null, checkins: [] })
    expect((await call(people.peopleTeam, 'GET', `/api/reviews/probation/${periodId}`)).body.canCancel).toBe(
      true,
    )
  })

  it('lets only the leaders above and the people team decide, and keeps the period open after 45 days', async () => {
    const decision = { decision: 'continue', note: 'Combinamos a regra da meta por escrito.' }
    const path = `/api/reviews/probation/${periodId}/checkpoints/45/decision`
    expect((await call(people.analyst, 'POST', path, decision)).status).toBe(403)
    expect((await call(people.peer, 'POST', path, decision)).status).toBe(403)
    expect(
      (
        await call(
          people.manager,
          'POST',
          `/api/reviews/probation/${periodId}/checkpoints/90/decision`,
          decision,
        )
      ).status,
    ).toBe(409)
    const decided = await call(people.manager, 'POST', path, decision)
    expect(decided.status).toBe(200)
    expect(decided.body.status).toBe('open')
    expect(decided.body.checkpoints[0]).toMatchObject({
      status: 'decided',
      decision: 'continue',
      decisionNote: 'Combinamos a regra da meta por escrito.',
      decidedBy: { id: people.manager },
    })
    expect((await call(people.manager, 'POST', path, decision)).status).toBe(409)
    expect(await handler.update(await threadOf('marcos'), 'ready')).toEqual({
      status: 'closed',
      messages: [],
    })
    const late = await handler.reply(viewerOf(people.analyst), await threadOf('bruna'), 'Mais uma coisa')
    expect(late).toEqual({
      status: 'closed',
      messages: [
        {
          text: 'Esta conversa da experiência já foi encerrada. Se quiser falar mais, procure o time de Gente.',
        },
      ],
    })
  })

  it('reads the 90 days without answers, warns when the decision is late and confirms the person', async () => {
    gateway.answer('probation_reading', {
      rows: [{ topic: 'Meta', atHiring: null, today: 'Sem resposta no check-in.', signal: 'watch' }],
      risk: false,
      riskReason: null,
      suggestion: null,
      summary: 'Sem respostas novas.',
    })
    clock = new Date('2027-03-24T12:00:00Z')
    await reviews.probation.tick()
    expect(sentTo('bruna').at(-1)?.text).toContain('90 dias')
    expect(sentTo('bruna').at(-1)?.text).toContain('• O que falta aprender?\n• O que mudou?')
    expect(sentTo('marcos').at(-1)?.text).toContain('• A pessoa fica?')
    expect(sentTo('bruna').at(-1)?.text).not.toContain('Outra pergunta')
    clock = new Date('2027-03-30T12:00:00Z')
    await reviews.probation.tick()
    const prompt = String(gateway.calls.at(-1)?.prompt)
    expect(prompt).toContain('Day 45: decision continue. Entrou forte na ligação e hoje está abaixo da meta.')
    expect(prompt).toContain('No answer.')
    expect(sentTo('lia')).toHaveLength(1)
    clock = new Date('2027-04-05T12:00:00Z')
    await reviews.probation.tick()
    await reviews.probation.tick()
    expect(sentTo('lia')).toHaveLength(2)
    expect(sentTo('lia')[1]?.text).toContain(
      'A decisão dos 90 dias de Bruna venceu em 3/4 sem resposta de Marcos',
    )
    const listed = await call(people.peopleTeam, 'GET', '/api/reviews/probation')
    expect(listed.body[0]).toMatchObject({ risk: false, waitingDecision: true, overdue: true })
    const decided = await call(
      people.director,
      'POST',
      `/api/reviews/probation/${periodId}/checkpoints/90/decision`,
      {
        decision: 'continue',
      },
    )
    expect(decided.body.status).toBe('confirmed')
    expect((await call(people.peopleTeam, 'GET', '/api/reviews/probation')).body).toEqual([])
    const all = await call(people.peopleTeam, 'GET', '/api/reviews/probation?status=all')
    expect(all.body[0]).toMatchObject({ status: 'confirmed', current: null })
  })

  it('lets the people team open one by hand, refuses a duplicate or a finished period, and ends it on the decision', async () => {
    clock = new Date('2027-01-20T15:00:00Z')
    expect((await call(people.manager, 'GET', '/api/reviews/probation/candidates')).status).toBe(403)
    const candidates = await call(people.peopleTeam, 'GET', '/api/reviews/probation/candidates')
    expect(candidates.body).toEqual([
      {
        person: expect.objectContaining({ id: people.peer, name: 'Caio' }),
        leader: expect.objectContaining({ id: people.manager }),
        startDate: '2027-01-11',
        day: 10,
        nextCheckpoint: { day: 45, dueOn: '2027-02-24' },
      },
    ])
    expect(
      (await call(people.manager, 'POST', '/api/reviews/probation', { personId: people.peer })).status,
    ).toBe(403)
    expect(
      (
        await call(people.peopleTeam, 'POST', '/api/reviews/probation', {
          personId: people.peer,
          startDate: '2026-09-01',
        })
      ).status,
    ).toBe(409)
    const opened = await call(people.peopleTeam, 'POST', '/api/reviews/probation', { personId: people.peer })
    expect(opened.status).toBe(201)
    expect(opened.body).toMatchObject({
      source: 'people_team',
      hiring: null,
      partner: null,
      startDate: '2027-01-11',
    })
    expect(
      (await call(people.peopleTeam, 'POST', '/api/reviews/probation', { personId: people.peer })).status,
    ).toBe(409)
    expect((await call(people.peopleTeam, 'GET', '/api/reviews/probation/candidates')).body).toEqual([])
    gateway.answer('probation_reading', () => {
      throw new ModelGatewayError('not_configured', 'probation_reading: AI_GATEWAY_API_KEY is not set')
    })
    clock = new Date('2027-02-14T12:00:00Z')
    await reviews.probation.tick()
    await handler.reply(viewerOf(people.peer), await threadOf('caio'), 'Tudo certo por aqui.')
    await handler.reply(viewerOf(people.manager), await threadOf('marcos'), 'Não está funcionando.')
    await reviews.probation.tick()
    const detail = await call(people.peopleTeam, 'GET', `/api/reviews/probation/${opened.body.id}`)
    expect(detail.body.checkpoints[0]).toMatchObject({ status: 'ready', reading: null })
    const before = sentTo('lia').length
    const ended = await call(
      people.peopleTeam,
      'POST',
      `/api/reviews/probation/${opened.body.id}/checkpoints/45/decision`,
      {
        decision: 'end',
      },
    )
    expect(ended.body.status).toBe('ended')
    expect(ended.body.checkpoints.map((checkpoint: { status: string }) => checkpoint.status)).toEqual([
      'decided',
      'closed',
    ])
    expect(sentTo('lia')).toHaveLength(before + 1)
    expect(sentTo('lia').at(-1)?.text).toContain(
      'A liderança decidiu encerrar a experiência de Caio nos 45 dias',
    )
  })

  it('closes the open probation when the person leaves and lets the people team cancel one', async () => {
    const director = await core.getPerson(people.director)
    if (!director) throw new Error('missing director')
    await core.upsertPerson({ ...director, startDate: '2027-01-18' })
    const opened = await call(people.peopleTeam, 'POST', '/api/reviews/probation', {
      personId: people.director,
    })
    expect(opened.status).toBe(201)
    expect(
      (await call(people.manager, 'POST', `/api/reviews/probation/${opened.body.id}/cancel`, { reason: 'x' }))
        .status,
    ).toBe(403)
    const cancelled = await call(
      people.peopleTeam,
      'POST',
      `/api/reviews/probation/${opened.body.id}/cancel`,
      {
        reason: 'Aberta por engano.',
      },
    )
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Aberta por engano.',
      canDecide: false,
    })
    const again = await call(people.peopleTeam, 'POST', '/api/reviews/probation', {
      personId: people.director,
    })
    expect(again.status).toBe(201)
    await core.upsertPerson({
      ...director,
      startDate: '2027-01-18',
      status: 'offboarded',
      endDate: '2027-01-20',
    })
    let status = ''
    for (let attempt = 0; attempt < 50 && status !== 'cancelled'; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      status = (await call(people.peopleTeam, 'GET', `/api/reviews/probation/${again.body.id}`)).body.status
    }
    expect(status).toBe('cancelled')
  })
})
