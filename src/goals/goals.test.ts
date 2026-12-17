import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { createConversationsModule } from '../conversations/index.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { createGoalsModule, type GoalsModule } from './index.js'
import { aiWrittenFields, alertReason, elapsedShare, progressNote, proposeCycle } from './model.js'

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

describe('goals model', () => {
  it('proposes the current quarter, or the next one when it is close', () => {
    expect(proposeCycle('2027-01-10')).toEqual({
      name: 'Metas do 1º trimestre de 2027',
      startsOn: '2027-01-10',
      endsOn: '2027-03-31',
    })
    expect(proposeCycle('2026-12-17')).toEqual({
      name: 'Metas do 1º trimestre de 2027',
      startsOn: '2027-01-01',
      endsOn: '2027-03-31',
    })
  })

  it('reads the pace of a goal against the cycle', () => {
    const cycle = { startsOn: '2027-01-01', endsOn: '2027-03-31' }
    const half = elapsedShare(cycle, '2027-02-14')
    expect(half).toBeCloseTo(0.5, 1)
    expect(alertReason({ progress: 20, confidence: 'on_track', missedUpdates: 0 }, half)).toBe('behind')
    expect(alertReason({ progress: 45, confidence: 'on_track', missedUpdates: 0 }, half)).toBe(null)
    expect(alertReason({ progress: 45, confidence: 'at_risk', missedUpdates: 0 }, half)).toBe('owner_flagged')
    expect(alertReason({ progress: 45, confidence: 'on_track', missedUpdates: 2 }, half)).toBe('silent')
    expect(alertReason({ progress: 0, confidence: null, missedUpdates: 0 }, 0.1)).toBe(null)
  })

  it('writes a short progress note', () => {
    expect(progressNote(null, 10, 0.1)).toBe(
      'Primeira atualização: 10%. Ainda é cedo no ciclo para medir o ritmo.',
    )
    expect(progressNote(30, 50, 0.5)).toBe(
      'Foi de 30% para 50% desde a última atualização. 50% do ciclo já foi, e no ritmo atual chega a cerca de 100% no fim.',
    )
  })

  it('marks the fields the leader kept from the AI', () => {
    const written = { title: 'A', measure: 'B', why: 'C' }
    expect(aiWrittenFields(written, { title: 'A', measure: 'X', why: 'C' })).toEqual(['title', 'why'])
    expect(aiWrittenFields(null, written)).toEqual([])
  })
})

describe.skipIf(!testDatabaseUrl)('goals', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let app: ReturnType<typeof createApp>
  let goals: GoalsModule
  let sessions: SessionStore
  let clock = new Date('2027-01-05T12:00:00Z')
  const gateway = createFakeGateway()
  const sent: { userId: string; text: string }[] = []
  const salesTeam = '10000000-0000-4000-8000-000000000001'
  let cycleId = ''
  let teamGoalId = ''
  let personGoalId = ''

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
    await core.upsertTeam({ id: salesTeam, name: 'Vendas', parentId: null, leadId: people.manager })
    await sessions.grantRole(people.peopleTeam, 'people_team')
    const conversations = createConversationsModule({
      pool,
      core,
      vault,
      gateway,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    goals = createGoalsModule({
      pool,
      core,
      gateway,
      evidence: conversations.service,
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
    app = createApp({ config, core, sessions, goals })
    gateway.answer('team_goals_draft', {
      goals: [
        {
          title: 'Renovar 90% das redes',
          measure: '90% das redes renovadas até 31/3',
          why: 'Ficou em 70% no ciclo passado.',
          evidence: [],
        },
        {
          title: 'Abrir dez escolas novas',
          measure: 'Dez contratos assinados',
          why: 'O time cresceu.',
          evidence: [],
        },
      ],
    })
  })

  afterAll(async () => {
    goals.service.stopTicker()
    await close()
  })

  it('proposes the cycle only to the people team and sends nothing before it opens', async () => {
    const asGente = await call(people.peopleTeam, 'GET', '/api/goals')
    expect(asGente.body.cycle).toBe(null)
    expect(asGente.body.proposal.name).toBe('Metas do 1º trimestre de 2027')
    expect((await call(people.manager, 'GET', '/api/goals')).body.proposal).toBe(null)
    await goals.service.tick()
    expect(sent).toHaveLength(0)
    expect(
      (
        await call(people.manager, 'POST', '/api/goals/cycles', {
          name: 'Metas do 1º trimestre de 2027',
          startsOn: '2027-01-01',
          endsOn: '2027-03-31',
        })
      ).status,
    ).toBe(403)
  })

  it('drafts the team goals when Gente opens the cycle and asks the leader to approve', async () => {
    const opened = await call(people.peopleTeam, 'POST', '/api/goals/cycles', {
      name: 'Metas do 1º trimestre de 2027',
      startsOn: '2027-01-01',
      endsOn: '2027-03-31',
    })
    expect(opened.status).toBe(201)
    cycleId = opened.body.cycle.id
    await goals.service.tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]?.userId).toBe('U-marcos@example.com')
    const asLeader = await call(people.manager, 'GET', '/api/goals')
    const drafted = asLeader.body.goals.filter((goal: { kind: string }) => goal.kind === 'team')
    expect(drafted).toHaveLength(2)
    expect(drafted[0].status).toBe('to_approve')
    expect(drafted[0].aiWritten).toEqual(['title', 'measure', 'why'])
    expect(drafted[0].canApprove).toBe(true)
    teamGoalId = drafted[0].id
    expect((await call(people.analyst, 'GET', '/api/goals')).body.goals).toHaveLength(0)
    await goals.service.tick()
    expect(sent).toHaveLength(1)
  })

  it('lets the leader edit and approve, and then everyone sees the team goal', async () => {
    expect((await call(people.analyst, 'POST', `/api/goals/items/${teamGoalId}/approve`)).status).toBe(403)
    const edited = await call(people.manager, 'PUT', `/api/goals/items/${teamGoalId}`, {
      title: 'Renovar 90% das redes',
      measure: '90% das redes com contrato renovado até 31/3',
      why: 'Ficou em 70% no ciclo passado.',
    })
    expect(edited.body.aiWritten).toEqual(['title', 'why'])
    const approved = await call(people.manager, 'POST', `/api/goals/items/${teamGoalId}/approve`)
    expect(approved.body.status).toBe('active')
    expect(approved.body.nextUpdateOn).toBe('2027-01-19')
    const asAnalyst = await call(people.analyst, 'GET', '/api/goals')
    expect(asAnalyst.body.goals.map((goal: { id: string }) => goal.id)).toEqual([teamGoalId])
    expect(asAnalyst.body.goals[0].evidence).toEqual([])
  })

  it('sets a person goal linked to the PDI and keeps it from peers', async () => {
    expect(
      (
        await call(people.peer, 'POST', '/api/goals/items', {
          personId: people.analyst,
          title: 'Fechar a carteira do Sul',
          measure: 'Cinco redes',
          why: '',
        })
      ).status,
    ).toBe(403)
    const created = await call(people.manager, 'POST', '/api/goals/items', {
      personId: people.analyst,
      title: 'Fechar a carteira do Sul',
      measure: 'Cinco redes',
      why: '',
    })
    expect(created.status).toBe(201)
    expect(created.body.status).toBe('active')
    expect(created.body.linkedPlan).toBe(false)
    personGoalId = created.body.id
    expect(sent.at(-1)?.userId).toBe('U-bruna@example.com')
    expect((await call(people.peer, 'GET', `/api/goals/items/${personGoalId}`)).status).toBe(403)
    expect((await call(people.analyst, 'GET', `/api/goals/items/${personGoalId}`)).body.canUpdate).toBe(true)
  })

  it('asks the owner every two weeks and proposes an alert only Gente sends', async () => {
    const before = sent.length
    clock = new Date('2027-01-20T12:00:00Z')
    await goals.service.tick()
    expect(
      sent
        .slice(before)
        .map((message) => message.userId)
        .sort(),
    ).toEqual(['U-bruna@example.com', 'U-marcos@example.com'])
    clock = new Date('2027-02-15T12:00:00Z')
    const updated = await call(people.analyst, 'POST', `/api/goals/items/${personGoalId}/updates`, {
      progress: 15,
      confidence: 'at_risk',
      comment: 'Duas redes adiaram a reunião.',
    })
    expect(updated.status).toBe(200)
    expect(updated.body.note).toContain('Primeira atualização: 15%.')
    expect(updated.body.updates).toHaveLength(1)
    const afterUpdate = sent.length
    const overview = await call(people.peopleTeam, 'GET', '/api/goals')
    expect(overview.body.alerts).toHaveLength(1)
    const alert = overview.body.alerts[0]
    expect(alert.reason).toBe('owner_flagged')
    expect(alert.leader.id).toBe(people.manager)
    expect(alert.message).toContain('Fechar a carteira do Sul')
    expect((await call(people.manager, 'GET', '/api/goals')).body.alerts).toEqual([])
    expect(
      (await call(people.manager, 'POST', `/api/goals/alerts/${alert.id}/decide`, { decision: 'approve' }))
        .status,
    ).toBe(403)
    const dismissed = await call(people.peopleTeam, 'POST', `/api/goals/alerts/${alert.id}/decide`, {
      decision: 'dismiss',
    })
    expect(dismissed.body.alerts[0].status).toBe('dismissed')
    await call(people.peopleTeam, 'POST', `/api/goals/alerts/${alert.id}/undo`)
    expect(sent.length).toBe(afterUpdate)
    const approved = await call(people.peopleTeam, 'POST', `/api/goals/alerts/${alert.id}/decide`, {
      decision: 'approve',
      message: 'Oi, Marcos! A meta da Bruna pede atenção.',
    })
    expect(approved.body.alerts[0].status).toBe('approved')
    expect(approved.body.alerts[0].sent).toBe(true)
    expect(sent.at(-1)).toEqual({
      userId: 'U-marcos@example.com',
      text: 'Oi, Marcos! A meta da Bruna pede atenção.',
    })
  })

  it('hands the person goals to the performance review as evidence', async () => {
    const evidence = await goals.service.goalEvidenceOf(people.analyst, '2027-01-01', '2027-12-31')
    expect(evidence).toEqual([
      expect.objectContaining({ kind: 'person', title: 'Fechar a carteira do Sul', progress: 15 }),
    ])
    const leader = await goals.service.goalEvidenceOf(people.manager, '2027-01-01', '2027-12-31')
    expect(leader.map((item) => item.kind)).toEqual(['team'])
  })

  it('drops the unapproved goals when Gente closes the cycle', async () => {
    await call(people.peopleTeam, 'POST', `/api/goals/cycles/${cycleId}/close`)
    const overview = await call(people.peopleTeam, 'GET', '/api/goals')
    expect(overview.body.cycle).toBe(null)
    const { rows } = await pool.query<{ status: string }>('SELECT status FROM goals ORDER BY status')
    expect(rows.map((row) => row.status)).toEqual(['active', 'active', 'dropped'])
  })
})
