import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway, type FakeGateway } from '../agents/fake-gateway.js'
import { createUnconfiguredGateway } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { createFakeRequestBoard } from './board.js'
import type { ActionContext, KindAgent } from './engine.js'
import { createFlowsModule, type FlowsModule } from './index.js'
import type { FlowDefinition, FlowStepDefinition } from './model.js'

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

const step = (key: string, extra: Partial<FlowStepDefinition>): FlowStepDefinition => ({
  key,
  name: key,
  detail: null,
  day: 0,
  until: true,
  owner: 'agent',
  action: null,
  prepares: null,
  approval: null,
  collects: [],
  meetings: [],
  ...extra,
})

const offboarding: FlowDefinition = {
  startsWith: 'request',
  anchor: 'request',
  planApprover: 'people_team',
  board: 'people',
  documents: [{ title: 'Política', body: 'A conversa é presencial.' }],
  steps: [
    step('plan_talk', { name: 'Preparar a conversa', action: 'prepare_talk', approval: 'people_team' }),
    step('talk', { name: 'Conversa de desligamento', owner: 'leader', day: 1 }),
    step('exit_survey', { name: 'Pesquisa de saída', action: 'wait_outside', day: 2 }),
    step('notice', { name: 'Aviso ao time', action: 'prepare_talk', day: 2 }),
  ],
}

const clock = new Date('2027-01-11T12:00:00Z')
const seen: { feedback: string | null; lessons: string[] }[] = []
let outsideAnswered = false

const testAgent: KindAgent = {
  kind: 'offboarding',
  starters: [{ name: 'Sem justa causa', definition: offboarding }],
  actions: [
    {
      key: 'prepare_talk',
      name: 'Prepara sala e roteiro',
      async run(ctx: ActionContext) {
        seen.push({ feedback: ctx.step.feedback, lessons: ctx.lessons })
        return { status: 'done', note: 'Sala Semente e roteiro prontos', output: { room: 'Semente' } }
      },
    },
    {
      key: 'wait_outside',
      name: 'Espera a resposta',
      async run(ctx: ActionContext) {
        if (!outsideAnswered) {
          return {
            status: 'waiting',
            note: 'Esperando a resposta',
            wakeAt: new Date(ctx.now.getTime() + 3600_000),
          }
        }
        return { status: 'done', note: 'Resposta recebida' }
      },
    },
  ],
}

const planAnswer = (skip: { key: string; reason: string }[]) => (call: { prompt: string }) => ({
  templateId: /Template (\S+) "/.exec(call.prompt)?.[1] ?? '',
  templateReason: 'É o único modelo.',
  summary: 'Desligamento sem justa causa, com conversa presencial.',
  skip,
  missing: ['Qual é o último dia?'],
})

describe.skipIf(!testDatabaseUrl)('flow engine', () => {
  let pool: Pool
  let close: () => Promise<void>
  let gateway: FakeGateway
  let board: ReturnType<typeof createFakeRequestBoard>
  let flows: FlowsModule
  let core: CoreStore
  let call: (
    as: string,
    method: string,
    path: string,
    body?: unknown,
  ) => Promise<{ status: number; body: Record<string, never> & Record<string, unknown> }>

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    core = new CoreStore(pool, await createTestVault(pool))
    const sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.director, 'Bruno', people.ceo))
    await core.upsertPerson(person(people.manager, 'Otavio', people.director))
    await core.upsertPerson(person(people.analyst, 'Davi', people.manager))
    await core.upsertPerson(person(people.peer, 'Eva', people.ceo))
    await core.upsertPerson(person(people.peopleTeam, 'Thaliny', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    const cookies = new Map<string, string>()
    for (const id of [people.manager, people.analyst, people.peer, people.peopleTeam, people.director]) {
      cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
    }
    gateway = createFakeGateway({ flow_plan: planAnswer([]) })
    board = createFakeRequestBoard()
    flows = createFlowsModule({ pool, core, gateway, board, now: () => clock, timeZone: 'America/Sao_Paulo' })
    flows.engine.registerAgent(testAgent)
    const app = createApp({ config, core, sessions, flows })
    call = async (as, method, path, body) => {
      const response = await app.request(`/api/flows${path}`, {
        method,
        headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      return { status: response.status, body: response.status === 204 ? {} : await response.json() }
    }
  })

  afterAll(async () => {
    await close()
  })

  it('publishes the starter templates of a kind once', async () => {
    expect(await flows.engine.seedStarters()).toBe(1)
    expect(await flows.engine.seedStarters()).toBe(0)
    const listed = await call(people.peopleTeam, 'GET', '/templates')
    const kind = (
      listed.body.kinds as {
        kind: string
        templates: { name: string; publishedVersion: number }[]
        actions: { key: string }[]
      }[]
    ).find((entry) => entry.kind === 'offboarding')
    expect(kind?.templates.map((t) => [t.name, t.publishedVersion])).toEqual([['Sem justa causa', 1]])
    expect(kind?.actions.map((a) => a.key)).toEqual(['prepare_talk', 'wait_outside'])
    expect((await call(people.manager, 'GET', '/templates')).status).toBe(403)
  })

  it('opens a request for someone only for them, their leaders and the people team', async () => {
    const ask = (as: string, kind: string) =>
      call(as, 'POST', '/requests', { kind, text: 'Pedido em nome do Davi.', personId: people.analyst })
    for (const kind of ['offboarding', 'time_off', 'admission', 'hiring']) {
      const refused = await ask(people.peer, kind)
      expect([refused.status, refused.body.error]).toEqual([403, 'forbidden'])
    }
    expect((await call(people.peopleTeam, 'GET', '/requests')).body.requests).toEqual([])
    for (const as of [people.analyst, people.director, people.peopleTeam])
      expect((await ask(as, 'hiring')).status).toBe(201)
  })

  it('plans a request, stops at each approval point, learns from a rejection and closes the card', async () => {
    gateway.answer(
      'flow_plan',
      planAnswer([
        { key: 'notice', reason: 'A pessoa pediu para avisar o time ela mesma.' },
        { key: 'talk', reason: 'A IA não pode tirar esta etapa.' },
      ]),
    )
    const started = await call(people.manager, 'POST', '/requests', {
      kind: 'offboarding',
      text: 'Desligamento do Davi, sem justa causa.',
      personId: people.analyst,
    })
    expect(started.status).toBe(201)
    const id = (started.body.request as { id: string }).id
    expect(started.body.request).toMatchObject({
      status: 'awaiting_plan_approval',
      title: 'Desligamento · Davi',
      plan: { missing: ['Qual é o último dia?'], skipped: [{ key: 'notice' }] },
    })
    const statuses = (body: Record<string, unknown>) =>
      (body.steps as { key: string; status: string }[]).map((s) => [s.key, s.status])
    expect(statuses(started.body)).toEqual([
      ['plan_talk', 'pending'],
      ['talk', 'pending'],
      ['exit_survey', 'pending'],
      ['notice', 'skipped'],
    ])
    expect(board.cards[0]).toMatchObject({ board: 'people', title: 'Desligamento · Davi' })
    expect(board.cards[0]?.description).toContain('Conversa de desligamento · a liderança')

    expect((await call(people.peer, 'GET', `/requests/${id}`)).status).toBe(404)
    expect((await call(people.analyst, 'GET', `/requests/${id}`)).status).toBe(200)
    expect((await call(people.manager, 'POST', `/requests/${id}/plan/approve`)).status).toBe(403)

    const approved = await call(people.peopleTeam, 'POST', `/requests/${id}/plan/approve`)
    expect(statuses(approved.body).slice(0, 2)).toEqual([
      ['plan_talk', 'awaiting_approval'],
      ['talk', 'pending'],
    ])

    const rejected = await call(people.peopleTeam, 'POST', `/requests/${id}/steps/plan_talk/reject`, {
      reason: 'Use a sala Ninho, mais reservada.',
    })
    expect(rejected.status).toBe(200)
    expect(seen.at(-1)).toEqual({
      feedback: 'Use a sala Ninho, mais reservada.',
      lessons: ['Use a sala Ninho, mais reservada.'],
    })
    expect(statuses(rejected.body)[0]).toEqual(['plan_talk', 'awaiting_approval'])

    const done = await call(people.peopleTeam, 'POST', `/requests/${id}/steps/plan_talk/approve`)
    const steps = done.body.steps as {
      key: string
      status: string
      assigneeId: string | null
      canAct: boolean
    }[]
    expect(statuses(done.body)).toEqual([
      ['plan_talk', 'done'],
      ['talk', 'waiting'],
      ['exit_survey', 'waiting'],
      ['notice', 'skipped'],
    ])
    expect(steps[1]?.assigneeId).toBe(people.manager)

    const asLeader = await call(people.manager, 'GET', `/requests/${id}`)
    expect(
      (asLeader.body.steps as { key: string; canAct: boolean }[]).find((s) => s.key === 'talk')?.canAct,
    ).toBe(true)
    expect((await call(people.analyst, 'POST', `/requests/${id}/steps/talk/complete`, {})).status).toBe(403)
    outsideAnswered = true
    expect(
      (await call(people.manager, 'POST', `/requests/${id}/steps/talk/complete`, { note: 'Feita' })).status,
    ).toBe(200)

    const closed = await call(people.peopleTeam, 'GET', `/requests/${id}`)
    expect(closed.body.request).toMatchObject({ status: 'done' })
    expect(board.cards[0]?.closed).toBe('resolved')
    expect(board.cards[0]?.notes).toContain('Plano aprovado.')
    expect(
      (closed.body.approvals as { point: string; decision: string }[]).map((a) => [a.point, a.decision]),
    ).toEqual([
      ['plan', 'approved'],
      ['plan_talk', 'rejected'],
      ['plan_talk', 'approved'],
    ])
  })

  it('returns the open request of a subject instead of opening a second one', async () => {
    const input = {
      kind: 'offboarding' as const,
      subjectRef: 'person:twice',
      title: 'Desligamento',
      text: 'Teste',
      source: 'event' as const,
    }
    const first = await flows.engine.start(input)
    const second = await flows.engine.start(input)
    expect(second.id).toBe(first.id)
  })

  it('follows the whole template when the agents are off', async () => {
    const off = createFlowsModule({ pool, core, gateway: createUnconfiguredGateway(), now: () => clock })
    off.engine.registerAgent(testAgent)
    const request = await off.engine.start({
      kind: 'offboarding',
      subjectRef: 'person:no-agent',
      title: 'Desligamento',
      text: 'Sem IA',
      source: 'event',
    })
    expect(request.plan).toMatchObject({
      skipped: [],
      summary: 'Plano do modelo Sem justa causa, com todas as etapas.',
    })
  })

  it('publishes a draft only when the agent of the kind runs every action, and tests it on past requests', async () => {
    const created = await call(people.peopleTeam, 'POST', '/templates', {
      kind: 'offboarding',
      name: 'Pedido da pessoa',
    })
    expect(created.status).toBe(201)
    const id = created.body.id as string
    expect(
      (await call(people.peopleTeam, 'POST', '/templates', { kind: 'offboarding', name: 'pedido da pessoa' }))
        .status,
    ).toBe(409)
    const broken = { ...offboarding, steps: [step('x', { action: 'fly_away' })] }
    expect(
      (await call(people.peopleTeam, 'PUT', `/templates/${id}/draft`, { definition: broken })).status,
    ).toBe(200)
    const refused = await call(people.peopleTeam, 'POST', `/templates/${id}/publish`)
    expect(refused).toMatchObject({ status: 422, body: { error: 'unknown_action', details: ['fly_away'] } })
    await call(people.peopleTeam, 'PUT', `/templates/${id}/draft`, { definition: offboarding })
    expect((await call(people.peopleTeam, 'POST', `/templates/${id}/publish`)).body).toMatchObject({
      version: 1,
    })

    const before = await pool.query('SELECT count(*) FROM flow_requests')
    gateway.answer('flow_plan', planAnswer([{ key: 'notice', reason: 'Não se aplica' }]))
    const tested = await call(people.peopleTeam, 'POST', `/templates/${id}/test`, { limit: 2 })
    expect(tested.status).toBe(200)
    const tests = tested.body.tests as { steps: { key: string; skipped: boolean; dueDate: string }[] }[]
    expect(tests.length).toBe(2)
    expect(tests[0]?.steps.find((s) => s.key === 'notice')?.skipped).toBe(true)
    expect((await pool.query('SELECT count(*) FROM flow_requests')).rows).toEqual(before.rows)
  })

  it('proposes template changes from the corrections since the last publish and remembers a dismissal', async () => {
    const listed = await call(people.peopleTeam, 'GET', '/templates')
    const starter = (listed.body.kinds as { kind: string; templates: { id: string; name: string }[] }[])
      .find((entry) => entry.kind === 'offboarding')
      ?.templates.find((t) => t.name === 'Sem justa causa')
    gateway.answer('flow_template_suggestions', {
      suggestions: [
        {
          text: 'Preparar a conversa já na sala Ninho.',
          definition: { ...offboarding, documents: [{ title: 'Sala', body: 'Use a sala Ninho.' }] },
        },
        { text: 'Quebrado', definition: { steps: [] } },
      ],
    })
    const proposed = await call(people.peopleTeam, 'POST', `/templates/${starter?.id}/suggestions`)
    expect((proposed.body.suggestions as { text: string }[]).map((s) => s.text)).toEqual([
      'Preparar a conversa já na sala Ninho.',
    ])
    expect(gateway.calls.at(-1)?.prompt).toContain('plan_talk: Use a sala Ninho, mais reservada.')
    expect(
      (
        await call(people.peopleTeam, 'POST', `/templates/${starter?.id}/suggestions/dismiss`, {
          text: 'Preparar a conversa já na sala Ninho.',
        })
      ).status,
    ).toBe(204)
    await call(people.peopleTeam, 'POST', `/templates/${starter?.id}/suggestions`)
    expect(gateway.calls.at(-1)?.prompt).toContain(
      'Dismissed proposals:\n- Preparar a conversa já na sala Ninho.',
    )
  })
  it('imports a request already in progress without running the agent or opening a card', async () => {
    const listed = await call(people.peopleTeam, 'GET', '/templates')
    const templateId = (listed.body.kinds as { kind: string; templates: { id: string; name: string }[] }[])
      .find((entry) => entry.kind === 'offboarding')
      ?.templates.find((t) => t.name === 'Sem justa causa')?.id
    const cardsBefore = board.cards.length
    const runsBefore = seen.length
    const input = {
      kind: 'offboarding',
      templateId,
      ref: 'slack-list:row-1',
      title: 'Desligamento · Eva',
      text: 'Importado da lista do Slack.',
      anchorDate: '2027-01-20',
      steps: [
        { key: 'plan_talk', done: ['Roteiro'], open: [] },
        { key: 'talk', done: [], open: ['Conversa'] },
        { key: 'notice', done: [], open: ['Aviso ao time'] },
      ],
    }
    expect((await call(people.manager, 'POST', '/requests/import', input)).status).toBe(403)
    expect(
      (
        await call(people.peopleTeam, 'POST', '/requests/import', {
          ...input,
          steps: [{ key: 'x', done: ['a'], open: [] }],
        })
      ).status,
    ).toBe(400)
    const imported = await call(people.peopleTeam, 'POST', '/requests/import', input)
    expect(imported.status).toBe(201)
    expect(imported.body.request).toMatchObject({
      status: 'running',
      subjectRef: 'import:slack-list:row-1',
      cardId: null,
      plan: { skipped: [{ key: 'exit_survey' }] },
    })
    const steps = (imported.body.steps as { key: string; status: string; owner: string; note: string }[]).map(
      (s) => [s.key, s.status, s.owner],
    )
    expect(steps).toEqual([
      ['plan_talk', 'done', 'people_team'],
      ['talk', 'waiting', 'leader'],
      ['exit_survey', 'skipped', 'agent'],
      ['notice', 'waiting', 'people_team'],
    ])
    expect(board.cards.length).toBe(cardsBefore)
    expect(seen.length).toBe(runsBefore)
    const again = await call(people.peopleTeam, 'POST', '/requests/import', input)
    expect((again.body.request as { id: string }).id).toBe((imported.body.request as { id: string }).id)
    const requestId = (imported.body.request as { id: string }).id
    const skipped = await call(people.peopleTeam, 'POST', `/requests/${requestId}/steps/notice/skip`, {
      reason: 'Só nesta saída',
    })
    expect(skipped.status).toBe(200)
    const { rows } = await pool.query<{ step: string; lesson: string }>(
      `SELECT step, lesson FROM flow_lessons WHERE lesson LIKE '%Só nesta saída'`,
    )
    expect(rows).toEqual([
      {
        step: 'plan',
        lesson: expect.stringContaining('In "Desligamento · Eva", a person left the step'),
      },
    ])
  })
})
