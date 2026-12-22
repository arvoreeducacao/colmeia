import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { createConversationsModule } from '../conversations/index.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { createDevelopmentModule, type DevelopmentModule } from './index.js'
import { type PlanContent, progressOf, stalledReason } from './model.js'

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
  startDate: '2023-03-06',
  endDate: null,
  ...extra,
})

const content: PlanContent = {
  goals: [
    {
      key: 'goal_1',
      title: 'Negociar sem desconto',
      why: '',
      actions: [
        {
          key: 'a',
          kind: 'practice',
          title: 'A',
          detail: '',
          dueOn: '2027-02-01',
          trackId: null,
          mentorId: null,
          doneAt: '2027-01-10T00:00:00Z',
        },
        {
          key: 'b',
          kind: 'project',
          title: 'B',
          detail: '',
          dueOn: '2027-03-01',
          trackId: null,
          mentorId: null,
          doneAt: null,
        },
      ],
    },
  ],
}

describe('development plan model', () => {
  it('counts actions and finds the next open due date', () => {
    expect(progressOf(content)).toEqual({ total: 2, done: 1, nextDueOn: '2027-03-01' })
  })

  it('calls a plan stalled when an action is late or the leader sits on the draft', () => {
    expect(stalledReason({ status: 'active', nextDueOn: '2027-03-01', draftedAt: null }, '2027-03-02')).toBe(
      'overdue',
    )
    expect(stalledReason({ status: 'active', nextDueOn: '2027-03-01', draftedAt: null }, '2027-03-01')).toBe(
      null,
    )
    expect(
      stalledReason(
        { status: 'to_approve', nextDueOn: null, draftedAt: '2027-01-01T10:00:00Z' },
        '2027-01-16',
      ),
    ).toBe('waiting_leader')
  })
})

describe.skipIf(!testDatabaseUrl)('development plans', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let app: ReturnType<typeof createApp>
  let development: DevelopmentModule
  let sessions: SessionStore
  let clock = new Date('2027-01-05T12:00:00Z')
  const gateway = createFakeGateway()
  const sent: { userId: string; text: string }[] = []
  let planId = ''

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        cookie: `colmeia_session=${(await sessions.create(as)).token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    return {
      status: response.status,
      body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text,
    }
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
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peer, 'Caio', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    const conversations = createConversationsModule({
      pool,
      core,
      vault,
      gateway,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    development = createDevelopmentModule({
      pool,
      core,
      vault,
      gateway,
      evidence: conversations.service,
      tracks: { catalog: async () => [{ id: 'negotiation', title: 'Negociação consultiva' }] },
      slack: {
        direct: {
          userByEmail: async (email) => `U-${email}`,
          direct: async (userId, message) => {
            sent.push({ userId, text: message.text })
            return { channel: `D-${userId}`, ts: String(sent.length) }
          },
        },
      },
      baseUrl: config.baseUrl,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    development.listen(core.events)
    app = createApp({ config, core, sessions, development })
    gateway.answer('development_plan_draft', {
      goals: [
        {
          title: 'Negociar sem dar desconto',
          why: 'Nas últimas conversas o desconto apareceu cedo.',
          evidence: [],
          actions: [
            {
              kind: 'track',
              title: 'Fazer a trilha de negociação',
              detail: '',
              dueInDays: 30,
              track: 1,
            },
            {
              kind: 'mentoring',
              title: 'Duas sessões com a mentora',
              detail: '',
              dueInDays: 20,
              track: null,
            },
          ],
        },
        {
          title: 'Conduzir a reunião de resultado',
          why: 'O cargo pede.',
          evidence: [],
          actions: [
            { kind: 'project', title: 'Conduzir a reunião de março', detail: '', dueInDays: 75, track: null },
          ],
        },
      ],
      mentor: { candidate: 1, reason: 'Negocia bem com redes.' },
    })
  })

  afterAll(async () => {
    development.service.stopTicker()
    await close()
  })

  it('lists who may get a new plan: the team of a leader, everyone for the people team', async () => {
    const names = async (as: string) =>
      ((await call(as, 'GET', '/api/development/candidates')).body as { name: string }[]).map((p) => p.name)
    expect(await names(people.manager)).toEqual(['Bruna', 'Caio'])
    expect(await names(people.peer)).toEqual([])
    expect(await names(people.peopleTeam)).toEqual(['Ana', 'Bruna', 'Caio', 'Diana', 'Marcos'])
    const inTeam = async (personId: string, ...roles: Viewer['roles'][number][]) =>
      (await development.service.requestable({ personId, roles: ['employee', ...roles] }, 'team')).map(
        (p) => p.name,
      )
    expect(await inTeam(people.manager)).toEqual(['Bruna', 'Caio'])
    expect(await inTeam(people.manager, 'people_team')).toEqual(['Bruna', 'Caio'])
    expect(await inTeam(people.peopleTeam, 'people_team')).toEqual([])
  })

  it('lets only the leaders or the people team ask for a plan', async () => {
    expect(
      (await call(people.peer, 'POST', '/api/development/plans', { personId: people.analyst })).status,
    ).toBe(403)
    expect(
      (await call(people.analyst, 'POST', '/api/development/plans', { personId: people.analyst })).status,
    ).toBe(403)
    const created = await call(people.manager, 'POST', '/api/development/plans', { personId: people.analyst })
    expect(created.status).toBe(201)
    expect(created.body.status).toBe('drafting')
    planId = created.body.id
    expect(
      (await call(people.peopleTeam, 'POST', '/api/development/plans', { personId: people.analyst })).status,
    ).toBe(409)
    const after = (await call(people.manager, 'GET', '/api/development/candidates')).body as {
      name: string
    }[]
    expect(after.map((p) => p.name)).toEqual(['Caio'])
  })

  it('drafts the plan, suggests a mentor and tells the leader once', async () => {
    await development.service.tick()
    await development.service.tick()
    const plan = await call(people.manager, 'GET', `/api/development/plans/${planId}`)
    expect(plan.body.status).toBe('to_approve')
    expect(plan.body.content.goals).toHaveLength(2)
    const [track, mentoring] = plan.body.content.goals[0].actions
    expect(track).toMatchObject({
      kind: 'track',
      trackId: 'negotiation',
      trackTitle: 'Negociação consultiva',
      dueOn: '2027-02-04',
    })
    expect(mentoring.mentor.id).toBe(plan.body.mentorSuggestion.person.id)
    expect([people.analyst, people.manager]).not.toContain(mentoring.mentor.id)
    expect(plan.body.canApprove).toBe(true)
    const toLeader = sent.filter((message) => message.userId === 'U-marcos@example.com')
    expect(toLeader).toHaveLength(1)
    expect(toLeader[0]?.text).toContain('Rascunhei o PDI de Bruna')
    expect(sent.some((message) => message.userId === 'U-bruna@example.com')).toBe(false)
  })

  it('hides the plan from the person until the leader approves it', async () => {
    expect((await call(people.analyst, 'GET', `/api/development/plans/${planId}`)).status).toBe(403)
    expect((await call(people.analyst, 'GET', '/api/development/mine')).body).toEqual([])
    expect((await call(people.peer, 'GET', `/api/development/plans/${planId}`)).status).toBe(403)
  })

  it('lets the leader edit and approve, then the person sees it', async () => {
    const plan = (await call(people.manager, 'GET', `/api/development/plans/${planId}`)).body
    const goals = plan.content.goals.map(
      (goal: { key: string; title: string; why: string; actions: Record<string, unknown>[] }) => ({
        key: goal.key,
        title: goal.title,
        why: goal.why,
        actions: goal.actions.map((action) => ({
          key: action.key,
          kind: action.kind,
          title: action.title,
          detail: action.detail,
          dueOn: action.dueOn,
          trackId: action.trackId,
          mentorId: action.mentorId,
          doneAt: action.doneAt,
        })),
      }),
    )
    goals[1].title = 'Conduzir a reunião de resultado do time'
    expect((await call(people.analyst, 'PUT', `/api/development/plans/${planId}`, { goals })).status).toBe(
      403,
    )
    const edited = await call(people.manager, 'PUT', `/api/development/plans/${planId}`, { goals })
    expect(edited.body.content.goals[1].title).toBe('Conduzir a reunião de resultado do time')
    expect(plan.aiWritten).toContain('goal_2.title')
    expect(edited.body.aiWritten).toContain('goal_1.title')
    expect(edited.body.aiWritten).not.toContain('goal_2.title')
    const approved = await call(people.manager, 'POST', `/api/development/plans/${planId}/approve`)
    expect(approved.body.status).toBe('active')
    expect(approved.body.nextCheckInOn).toBe('2027-02-04')
    const mine = await call(people.analyst, 'GET', '/api/development/mine')
    expect(mine.body).toHaveLength(1)
    expect(mine.body[0].mentorSuggestion).toBe(null)
    expect(mine.body[0].aiWritten).toEqual([])
    expect(mine.body[0].canMarkActions).toBe(true)
    expect(sent.at(-1)).toMatchObject({ userId: 'U-bruna@example.com' })
  })

  it('lets the person mark an action done', async () => {
    const marked = await call(people.analyst, 'PUT', `/api/development/plans/${planId}/actions/action_1_2`, {
      done: true,
    })
    expect(marked.status).toBe(200)
    expect(marked.body.actionsDone).toBe(1)
    expect(marked.body.nextDueOn).toBe('2027-02-04')
  })

  it('checks in a month later and tells the leader about late actions', async () => {
    sent.length = 0
    clock = new Date('2027-02-05T12:00:00Z')
    await development.service.tick()
    await development.service.tick()
    expect(sent.map((message) => message.userId)).toEqual(['U-bruna@example.com', 'U-marcos@example.com'])
    expect(sent[0]?.text).toContain('Faltam 2 ações')
    expect(sent[1]?.text).toContain('1 ação atrasada')
    const list = await call(people.peopleTeam, 'GET', '/api/development/plans')
    expect(list.body[0]).toMatchObject({ id: planId, stalled: 'overdue', nextCheckInOn: '2027-03-07' })
  })

  it('starts a plan when a review is signed', async () => {
    await core.appendEvent({
      personId: people.peer,
      type: 'review_signed',
      occurredAt: clock.toISOString(),
      source: 'reviews',
      tier: 'development',
      summary: 'Avaliação assinada',
      ref: 'performance_review:x',
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    const list = await call(people.manager, 'GET', '/api/development/plans')
    const started = list.body.find((plan: { person: { id: string } }) => plan.person.id === people.peer)
    expect(started).toMatchObject({ source: 'review', status: 'drafting' })
  })

  it('shows a leader who is also in the people team only their own team when asked for it', async () => {
    expect(
      (await call(people.ceo, 'POST', '/api/development/plans', { personId: people.peopleTeam })).status,
    ).toBe(201)
    await sessions.grantRole(people.director, 'people_team')
    try {
      const ids = async (as: string, query: string) =>
        (await call(as, 'GET', `/api/development/plans${query}`)).body.map(
          (plan: { person: { id: string } }) => plan.person.id,
        )
      expect((await ids(people.director, '')).sort()).toEqual(
        [people.analyst, people.peer, people.peopleTeam].sort(),
      )
      expect((await ids(people.director, '?scope=team')).sort()).toEqual([people.analyst, people.peer].sort())
      expect(await ids(people.peopleTeam, '?scope=team')).toEqual([])
      expect((await ids(people.peopleTeam, '')).sort()).toEqual([people.analyst, people.peer].sort())
      expect((await call(people.director, 'GET', '/api/development/plans?scope=other')).status).toBe(400)
      const listed = await call(people.peopleTeam, 'GET', '/api/development/plans')
      const plan = listed.body.find((item: { person: { id: string } }) => item.person.id === people.analyst)
      const path = `/api/development/plans/${plan.id}`
      expect((await call(people.peopleTeam, 'GET', path)).status).toBe(200)
      expect((await call(people.peopleTeam, 'GET', `${path}?scope=team`)).status).toBe(404)
      expect((await call(people.director, 'GET', `${path}?scope=team`)).status).toBe(200)
    } finally {
      await sessions.revokeRole(people.director, 'people_team')
    }
  })
})
