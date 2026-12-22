import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway, type FakeGateway } from '../agents/fake-gateway.js'
import type { ModelCall } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Role, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createFlowsModule, type FlowsModule } from '../flows/index.js'
import { FlowSlack } from '../flows/slack.js'
import { createFakeCalendar } from '../recruiting/ports.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { SlackThreads } from '../slack/threads.js'
import { createOffboardingModule, type OffboardingModule } from './index.js'
import type { ExitReason, ExitRegistration, OwnExit } from './register-model.js'
import type { OffboardingDetails } from './service.js'
import { offboardingSlack } from './slack.js'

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
  startDate: '2025-03-03',
  endDate: null,
})

const viewer = (personId: string, ...roles: Role[]): Viewer => ({ personId, roles: ['employee', ...roles] })
const luana = viewer(people.peopleTeam, 'people_team')
const opening = new Date('2027-01-11T12:00:00Z')
let clock = opening
let asked = 0
const SECRET = 'Recebi uma proposta que não dá para recusar'

describe.skipIf(!testDatabaseUrl)('the exit register', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let sessions: SessionStore
  let gateway: FakeGateway
  let flows: FlowsModule
  let offboarding: OffboardingModule
  let app: ReturnType<typeof createApp>
  let slack: ReturnType<typeof offboardingSlack>
  let reasonId = ''
  const cookies = new Map<string, string>()
  const notices: { personId: string; text: string }[] = []

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  const ask = (extra: Record<string, unknown> = {}) =>
    call(people.analyst, 'POST', '/api/offboarding/mine', {
      lastDay: '2027-02-10',
      reasonId,
      comment: SECRET,
      email: 'Lara@home.example.org',
      ...extra,
    })
  const openRequest = async () =>
    (await flows.engine.ofPerson('offboarding', people.analyst)).find((item) => item.closedAt === null)
  const seenBy = async (as: string) =>
    (await call(as, 'GET', '/api/flows/requests?kind=offboarding&open=true')).body.requests as {
      id: string
      requestText: string
    }[]
  const detailsOf = async (id: string) =>
    (await call(people.peopleTeam, 'GET', `/api/offboarding/${id}`)).body as OffboardingDetails &
      ExitRegistration

  const messages = async () => {
    const sent: { to: string; text: string }[] = []
    await new FlowSlack({
      engine: flows.engine,
      core,
      direct: {
        userByEmail: async (email) => email,
        direct: async (to, message) => {
          sent.push({ to, text: JSON.stringify(message) })
          return { channel: `D-${to}`, ts: randomUUID() }
        },
      },
      threads: new SlackThreads(pool),
      roles: sessions,
      kinds: [slack.kind],
    }).dispatch()
    return sent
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
    await core.upsertPerson(person(people.analyst, 'Lara', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Helena', people.ceo))
    await core.upsertPerson(person(people.payroll, 'Paula', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.payroll, 'payroll')
    for (const id of [people.manager, people.analyst, people.peopleTeam, people.payroll])
      cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
    gateway = createFakeGateway({
      offboarding_exit: {
        exitType: 'Demissão pela empresa',
        reason: 'Reestruturação do time',
        lastDay: '2027-01-20',
        notice: 'paid',
      },
    })
    gateway.answer('flow_plan', (planCall: ModelCall<unknown>) => ({
      templateId: /Template (\S+) "Desligamento"/.exec(planCall.prompt)?.[1] ?? '',
      templateReason: 'Desligamento CLT.',
      summary: 'Resumo do pedido.',
      skip: [],
      missing: [],
    }))
    gateway.answer('flow_slack_person', { personId: people.analyst })
    flows = createFlowsModule({ pool, core, gateway, now: () => clock, timeZone: 'America/Sao_Paulo' })
    const actions = new AgentActionLog(pool)
    offboarding = createOffboardingModule({
      pool,
      vault,
      roles: sessions,
      engine: flows.engine,
      core,
      gateway,
      actions,
      calendar: createFakeCalendar(),
      timeZone: 'America/Sao_Paulo',
      now: () => clock,
      baseUrl: 'https://people.example.com',
      asked: () => {
        asked += 1
      },
      notify: async (personId, text) => {
        notices.push({ personId, text })
      },
    })
    await flows.engine.seedStarters()
    app = createApp({ config, sessions, core, flows, offboarding })
    slack = offboardingSlack({
      service: offboarding.service,
      linkTo: offboarding.linkTo,
      ownPage: offboarding.ownPage,
      engine: flows.engine,
      core,
      gateway,
      actions,
      viewerOf: (id) => sessions.viewerOf(id),
    })
    const { reasons } = (await call(people.peopleTeam, 'GET', '/api/offboarding/reasons')).body as {
      reasons: ExitReason[]
    }
    await call(people.peopleTeam, 'PUT', '/api/offboarding/settings', { ownAsks: true })
    reasonId = reasons.find((reason) => reason.name === 'Outra oportunidade de trabalho')?.id ?? ''
  })

  beforeEach(async () => {
    const open = await openRequest()
    if (open) await flows.engine.cancel(luana, open.id, 'Fim do teste')
    notices.length = 0
    clock = opening
    asked = 0
  })

  afterAll(async () => {
    await close?.()
  })

  it('takes the request of who leaves to the people team, and hides it from the leader until it is accepted', async () => {
    await core.writeField(people.analyst, 'personal_email', 'lara.old@home.example.org')
    const before = (await call(people.analyst, 'GET', '/api/offboarding/mine')).body as OwnExit
    expect(before).toMatchObject({
      today: '2027-01-11',
      suggestedLastDay: '2027-02-10',
      email: 'lara.old@home.example.org',
      ask: null,
    })
    expect(before.reasons.map((reason) => reason.name)).toContain('Outra oportunidade de trabalho')
    expect(before.reasons.map((reason) => reason.name)).not.toContain('Desempenho')

    const sent = await ask()
    expect(sent.status).toBe(201)
    expect(sent.body.ask).toMatchObject({
      lastDay: '2027-02-10',
      reason: 'Outra oportunidade de trabalho',
      comment: SECRET,
      email: 'lara@home.example.org',
      state: 'waiting',
      canCancel: true,
    })
    const request = await openRequest()
    const id = request?.id as string
    expect(await seenBy(people.manager)).toEqual([])
    expect((await call(people.manager, 'GET', `/api/flows/requests/${id}`)).status).toBe(404)
    expect((await call(people.manager, 'GET', `/api/offboarding/${id}`)).status).toBe(403)
    expect((await seenBy(people.peopleTeam)).map((item) => item.id)).toEqual([id])

    const details = await detailsOf(id)
    expect(details.asks).toEqual([
      {
        byName: 'Lara',
        own: true,
        lastDay: '2027-02-10',
        reason: 'Outra oportunidade de trabalho',
        comment: SECRET,
        askedAt: clock.toISOString(),
        cancelledAt: null,
      },
    ])
    expect(details.contact).toMatchObject({
      email: 'lara@home.example.org',
      source: 'person',
      confirmedByName: 'Lara',
    })

    const readings = gateway.calls.filter((item) => item.feature === 'offboarding_exit').length
    await flows.engine.approvePlan(luana, id)
    expect(gateway.calls.filter((item) => item.feature === 'offboarding_exit')).toHaveLength(readings)
    expect(await detailsOf(id)).toMatchObject({
      exitType: 'Pedido de demissão',
      reason: 'Outra oportunidade de trabalho',
      lastDay: '2027-02-10',
      notice: { kind: 'worked', days: 30 },
    })
    const led = await seenBy(people.manager)
    expect(led).toMatchObject([{ id, requestText: '', plan: { summary: '' } }])
    const view = await call(people.manager, 'GET', `/api/flows/requests/${id}`)
    expect(JSON.stringify(view.body)).not.toContain('Outra oportunidade')
    expect(
      JSON.stringify((await call(people.peopleTeam, 'GET', `/api/flows/requests/${id}`)).body),
    ).not.toContain(SECRET)

    expect((await call(people.analyst, 'GET', '/api/offboarding/mine')).body.ask).toMatchObject({
      state: 'accepted',
      canCancel: false,
    })
    expect(await call(people.analyst, 'POST', '/api/offboarding/mine/cancel')).toMatchObject({
      status: 409,
      body: { error: 'handled' },
    })
    expect(
      (await call(people.analyst, 'POST', `/api/flows/requests/${id}/cancel`, { reason: 'Mudei de ideia' }))
        .status,
    ).toBe(409)
  })

  it('shows the leader the exit and the date, never the reason, the comment or the notes of the people team', async () => {
    const { reasons } = (await call(people.peopleTeam, 'GET', '/api/offboarding/reasons')).body as {
      reasons: ExitReason[]
    }
    const about = reasons.find((reason) => reason.name === 'Relação com a liderança')
    expect((await ask({ reasonId: about?.id })).status).toBe(201)
    const id = (await openRequest())?.id as string
    const first = await messages()
    expect(first.map((item) => item.to)).toEqual(['helena@example.com'])
    expect(first[0]?.text).toContain('Só o time de Gente e o DP sabem')
    await flows.engine.approvePlan(luana, id)
    const draft = (await flows.engine.stepsOf(id)).find((step) => step.definition.action === 'draft_exit')
    await flows.engine.rejectStep(luana, id, draft?.key as string, 'A saída é pela Relação com a liderança.')
    const again = (await flows.engine.stepsOf(id)).find((step) => step.key === draft?.key)
    if (again?.status === 'awaiting_approval') await flows.engine.approveStep(luana, id, again.key)

    const pages = [
      `/api/flows/requests/${id}`,
      '/api/flows/requests?kind=offboarding',
      '/api/flows/requests/open',
      `/api/people/${people.analyst}`,
    ]
    for (const path of pages) {
      const seen = JSON.stringify((await call(people.manager, 'GET', path)).body)
      expect(seen).not.toContain('Relação com a liderança')
      expect(seen).not.toContain(SECRET)
    }
    const view = await call(people.manager, 'GET', `/api/flows/requests/${id}`)
    expect(view.status).toBe(200)
    expect(view.body.request.anchorDate).toBe('2027-01-20')
    expect((await call(people.manager, 'GET', `/api/offboarding/${id}`)).status).toBe(403)

    const sent = await messages()
    expect(sent.map((item) => item.to)).toContain('marcos@example.com')
    const toLeader = JSON.stringify(sent.filter((item) => item.to === 'marcos@example.com'))
    expect(toLeader).not.toContain('Relação com a liderança')
    expect(toLeader).not.toContain(SECRET)
    const team = await call(people.peopleTeam, 'GET', `/api/flows/requests/${id}`)
    expect(JSON.stringify(team.body.approvals)).toContain('Relação com a liderança')
  })

  it('starts closed, and only the people team opens it', async () => {
    const settings = (as: string, body?: unknown) =>
      call(as, body ? 'PUT' : 'GET', '/api/offboarding/settings', body)
    const door = async () => (await call(people.analyst, 'GET', '/api/offboarding/mine/door')).body
    await pool.query('DELETE FROM exit_settings')
    expect(await door()).toEqual({ open: false, asked: false })
    expect(await ask()).toMatchObject({ status: 409, body: { error: 'closed' } })
    expect(await openRequest()).toBeUndefined()
    const said = await slack.handler.start(viewer(people.analyst), 'Quero pedir demissão.')
    expect(said.messages[0]?.text).toContain('procure o time de Gente')
    expect((await settings(people.manager)).status).toBe(403)
    expect((await settings(people.manager, { ownAsks: true })).status).toBe(403)
    await expect(
      offboarding.register.changeSettings(viewer(people.ceo, 'admin'), { ownAsks: true }),
    ).rejects.toThrow()
    expect((await settings(people.peopleTeam)).body).toEqual({
      ownAsks: false,
      leadersReadReason: false,
      canChange: true,
    })

    expect((await settings(people.peopleTeam, { ownAsks: true })).body.ownAsks).toBe(true)
    expect((await ask()).status).toBe(201)
    await settings(people.peopleTeam, { ownAsks: false })
    expect(await door()).toEqual({ open: false, asked: true })
    expect((await call(people.analyst, 'POST', '/api/offboarding/mine/cancel')).status).toBe(200)
    await settings(people.peopleTeam, { ownAsks: true })
  })

  it('keeps nothing in the clear', async () => {
    await ask()
    const { rows } = await pool.query(
      'SELECT a.reason, a.comment, c.email FROM exit_asks a JOIN exit_contacts c USING (request_id)',
    )
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows)
      for (const value of [row.reason, row.comment, row.email]) expect(value).toMatch(/^enx1\./)
  })

  it('lets the person cancel while nobody took it, and never shows it to the leader', async () => {
    await ask()
    const id = (await openRequest())?.id as string
    expect(await ask()).toMatchObject({ status: 409, body: { error: 'already_asked' } })
    const cancelled = await call(people.analyst, 'POST', '/api/offboarding/mine/cancel')
    expect(cancelled).toMatchObject({ status: 200, body: { ask: null } })
    expect((await flows.engine.requestOf(id))?.status).toBe('cancelled')
    expect(await core.readField(luana, people.analyst, 'exit_reason', 'test')).toBeNull()
    expect((await call(people.manager, 'GET', `/api/flows/requests/${id}`)).status).toBe(404)
    expect(notices).toEqual([
      { personId: people.peopleTeam, text: expect.stringContaining('*Lara cancelou o pedido de saída*') },
    ])
    expect((await call(people.analyst, 'POST', '/api/offboarding/mine/cancel')).status).toBe(404)
    expect((await ask()).status).toBe(201)
  })

  it('refuses a work address, a day that passed, a day too far and an unknown reason', async () => {
    expect((await ask({ email: 'lara@example.com' })).body).toEqual({ error: 'work_email' })
    expect((await ask({ email: 'lara' })).body).toEqual({ error: 'invalid_input' })
    expect((await ask({ lastDay: '2027-01-10' })).body).toEqual({ error: 'past_day' })
    expect((await ask({ lastDay: '2029-01-10' })).status).toBe(422)
    expect((await ask({ reasonId: people.ceo })).body).toEqual({ error: 'unknown_reason' })
    expect(await openRequest()).toBeUndefined()
    expect((await pool.query('SELECT 1 FROM exit_asks WHERE request_id IS NULL')).rowCount).toBe(0)
    expect(
      (
        await call(people.analyst, 'POST', '/api/flows/requests', {
          kind: 'offboarding',
          personId: people.analyst,
          text: 'Quero sair.',
        })
      ).status,
    ).toBe(403)
  })

  it('takes the exit a leader registers while the request of the person is closed', async () => {
    await call(people.peopleTeam, 'PUT', '/api/offboarding/settings', { ownAsks: false })
    const { body } = await call(people.manager, 'POST', '/api/offboarding/requests', {
      personIds: [people.analyst],
      text: 'O projeto acabou.',
      lastDay: '2027-01-29',
    })
    expect(body).toMatchObject({ created: [{ personId: people.analyst }], failed: [] })
    await call(people.peopleTeam, 'PUT', '/api/offboarding/settings', { ownAsks: true })
  })

  it('uses the day the leader expects instead of the one the agent reads', async () => {
    const asked = (lastDay: string | null) =>
      call(people.manager, 'POST', '/api/offboarding/requests', {
        personIds: [people.analyst],
        text: 'O projeto acabou.',
        lastDay,
      })
    expect((await asked('2027-01-05')).body).toMatchObject({ created: [], failed: [{ error: 'past_day' }] })
    expect((await asked('2027-01-29')).body.created).toHaveLength(1)
    const id = (await openRequest())?.id as string
    await flows.engine.approvePlan(luana, id)
    const details = await detailsOf(id)
    expect(details.lastDay).toBe('2027-01-29')
    expect(details.asks).toMatchObject([
      { byName: 'Marcos', own: false, lastDay: '2027-01-29', comment: 'O projeto acabou.' },
    ])
    expect((await seenBy(people.manager)).map((item) => item.id)).toEqual([id])
  })

  it('keeps each side unaware when both ask for the same exit', async () => {
    await call(people.manager, 'POST', '/api/offboarding/requests', {
      personIds: [people.analyst],
      text: 'O projeto acabou.',
      lastDay: '2027-01-29',
    })
    const request = await openRequest()
    const id = request?.id as string
    const alone = (await call(people.analyst, 'GET', '/api/offboarding/mine')).body as OwnExit
    expect(alone.ask).toBeNull()
    const sent = await ask()
    expect(sent).toMatchObject({ status: 201, body: { ask: { state: 'waiting', canCancel: true } } })
    expect(notices).toEqual([
      { personId: people.peopleTeam, text: expect.stringContaining('*Lara pediu para sair*') },
    ])
    await flows.engine.approvePlan(luana, id)
    expect((await call(people.analyst, 'GET', '/api/offboarding/mine')).body.ask.state).toBe('waiting')
    expect((await detailsOf(id)).exitType).toBe('Demissão pela empresa')
    expect((await detailsOf(id)).asks.map((item) => item.own).sort()).toEqual([false, true])
    expect((await call(people.analyst, 'GET', `/api/flows/requests/${id}`)).status).toBe(404)

    expect((await call(people.analyst, 'POST', '/api/offboarding/mine/cancel')).body.ask).toBeNull()
    expect((await openRequest())?.id).toBe(id)
    await ask()
    notices.length = 0
    await flows.engine.cancel(luana, id, 'A empresa desistiu')
    expect(notices[0]?.text).toContain('*Lara também tinha pedido para sair*')
  })

  it('answers each side in Slack without telling about the other', async () => {
    const lara = viewer(people.analyst)
    const marcos = viewer(people.manager)
    const own = await slack.handler.start(lara, 'Quero pedir demissão.')
    expect(own.forget).toBe(true)
    expect(own.messages[0]?.text).toContain('Ainda não enviei nada.')
    expect(own.messages[0]?.text).toContain('https://people.example.com/me/exit')
    expect(own.messages[0]?.text).toContain('só fica sabendo depois que o time de Gente aceitar')
    expect(await openRequest()).toBeUndefined()
    await ask()
    const again = await slack.handler.start(lara, 'Quero pedir demissão.')
    expect(again.messages[0]?.text).toContain('já está com o time de Gente')
    const led = await slack.handler.start(marcos, 'Quero desligar a Lara.')
    expect(led.forget).toBe(true)
    expect(led.messages[0]?.text).toContain('Abri o pedido de desligamento de Lara')
    const id = (await openRequest())?.id as string
    expect((await call(people.manager, 'GET', `/api/flows/requests/${id}`)).status).toBe(404)
    await flows.engine.cancel(luana, id, 'Outro caso')

    await slack.handler.start(marcos, 'Quero desligar a Lara.')
    const late = await slack.handler.start(lara, 'Quero pedir demissão.')
    expect(late.forget).toBe(true)
    expect(late.messages).toEqual(own.messages)
  })

  it('tells the people team at once and reminds it after one business day, until someone takes it', async () => {
    await ask()
    expect(asked).toBe(1)
    const id = (await openRequest())?.id as string
    expect(await offboarding.register.remind()).toBe(0)
    clock = new Date('2027-01-12T12:30:00Z')
    expect(await offboarding.register.remind()).toBe(1)
    expect(notices).toEqual([
      {
        personId: people.peopleTeam,
        text: expect.stringContaining('*O pedido de saída de Lara ainda espera resposta*'),
      },
    ])
    expect(notices[0]?.text).toContain('pediu em 11/01/2027')
    expect(await offboarding.register.remind()).toBe(0)
    clock = new Date('2027-01-13T12:30:00Z')
    expect(await offboarding.register.remind()).toBe(1)
    await flows.engine.approvePlan(luana, id)
    clock = new Date('2027-01-14T12:30:00Z')
    expect(await offboarding.register.remind()).toBe(0)
  })

  it('waits for the people team even when the template skips the approval of the plan', async () => {
    await ask()
    const request = await openRequest()
    if (!request) throw new Error('no request')
    expect(flows.engine.planApproverOf(request, { planApprover: null })).toBe('people_team')
    expect(flows.engine.planApproverOf(request, { planApprover: 'leader' })).toBe('people_team')
    expect(
      flows.engine.planApproverOf({ ...request, requestedBy: people.manager }, { planApprover: 'leader' }),
    ).toBe('leader')
  })

  it('has the people team confirm the personal address when the leader registered', async () => {
    await call(people.manager, 'POST', '/api/offboarding/requests', {
      personIds: [people.analyst],
      text: 'O projeto acabou.',
      lastDay: '2027-01-29',
    })
    const id = (await openRequest())?.id as string
    expect((await detailsOf(id)).contact).toEqual({
      email: 'lara.old@home.example.org',
      source: 'admission',
      confirmedAt: null,
      confirmedByName: null,
    })
    const path = `/api/offboarding/${id}/contact`
    expect((await call(people.manager, 'PUT', path, { email: 'x@home.example.org' })).status).toBe(403)
    expect((await call(people.payroll, 'PUT', path, { email: 'x@home.example.org' })).status).toBe(403)
    expect((await call(people.peopleTeam, 'PUT', path, { email: 'lara@example.com' })).body).toEqual({
      error: 'work_email',
    })
    const confirmed = await call(people.peopleTeam, 'PUT', path, { email: 'lara.old@home.example.org' })
    expect(confirmed.body.contact).toMatchObject({
      email: 'lara.old@home.example.org',
      source: 'people_team',
      confirmedByName: 'Helena',
    })
  })

  it('keeps the list of reasons with the people team', async () => {
    const path = '/api/offboarding/reasons'
    expect((await call(people.manager, 'GET', path)).status).toBe(403)
    expect((await call(people.payroll, 'POST', path, { decidedBy: 'person', name: 'Outro' })).status).toBe(
      403,
    )
    const created = await call(people.peopleTeam, 'POST', path, {
      decidedBy: 'person',
      name: 'Voltar a estudar',
    })
    expect(created).toMatchObject({ status: 201, body: { name: 'Voltar a estudar', archived: false } })
    expect(
      await call(people.peopleTeam, 'POST', path, { decidedBy: 'person', name: 'voltar a estudar' }),
    ).toMatchObject({ status: 409, body: { error: 'duplicate_name', archived: false } })
    const one = `${path}/${created.body.id}`
    expect((await call(people.peopleTeam, 'PUT', one, { name: 'Estudar fora' })).body.name).toBe(
      'Estudar fora',
    )
    expect((await call(people.peopleTeam, 'PUT', one, { archived: true })).body.archived).toBe(true)
    const own = (await call(people.analyst, 'GET', '/api/offboarding/mine')).body as OwnExit
    expect(own.reasons.map((reason) => reason.name)).not.toContain('Estudar fora')
    expect((await ask({ reasonId: created.body.id })).body).toEqual({ error: 'unknown_reason' })
    expect((await call(people.peopleTeam, 'PUT', `${path}/${people.ceo}`, { archived: true })).status).toBe(
      404,
    )
  })
})
