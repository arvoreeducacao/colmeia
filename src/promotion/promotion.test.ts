import { afterAll, beforeAll, describe, expect, it } from 'vitest'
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
import { FlowError, requestRef } from '../flows/engine.js'
import { createFlowsModule, type FlowsModule } from '../flows/index.js'
import { FlowSlack, flowSlackText } from '../flows/slack.js'
import type { PhoneNotice } from '../phone/notices.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { SlackThreads } from '../slack/threads.js'
import type { SlackMessage } from '../slack/web-api.js'
import { createPromotionModule, type PromotionModule } from './index.js'
import { promotionSlack } from './slack.js'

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

const positions = {
  mid: '00000000-0000-4000-8000-0000000000b1',
  senior: '00000000-0000-4000-8000-0000000000b2',
}
const teams = {
  product: '00000000-0000-4000-8000-0000000000c1',
  data: '00000000-0000-4000-8000-0000000000c2',
}
const bia = '00000000-0000-4000-8000-0000000000d1'
const bruno = '00000000-0000-4000-8000-0000000000d2'
const carla = '00000000-0000-4000-8000-0000000000d3'

const person = (
  id: string,
  name: string,
  leaderId: string | null,
  place: { positionId?: string; teamId?: string } = {},
): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: place.positionId ?? null,
  teamId: place.teamId ?? null,
  leaderId,
  status: 'active',
  startDate: '2024-03-01',
  endDate: null,
})

const viewer = (personId: string, ...roles: Role[]): Viewer => ({ personId, roles: ['employee', ...roles] })

let clock = new Date('2027-01-11T12:00:00Z')

describe.skipIf(!testDatabaseUrl)('promotion flow', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let gateway: FakeGateway
  let flows: FlowsModule
  let promotion: PromotionModule
  let app: ReturnType<typeof createApp>
  let sessions: SessionStore
  let actions: AgentActionLog
  const told: { userId: string; message: SlackMessage }[] = []
  const cookies = new Map<string, string>()

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json().catch(() => null) }
  }

  const stepsOf = async (id: string) =>
    Object.fromEntries((await flows.engine.stepsOf(id)).map((step) => [step.key, step]))

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    core = new CoreStore(pool, await createTestVault(pool))
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPosition({ id: positions.mid, title: 'Analista', level: 'Pleno', track: 'individual' })
    await core.upsertPosition({
      id: positions.senior,
      title: 'Analista',
      level: 'Sênior',
      track: 'individual',
    })
    await core.upsertTeam({ id: teams.product, name: 'Produto', parentId: null, leadId: null })
    await core.upsertTeam({ id: teams.data, name: 'Dados', parentId: null, leadId: null })
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.director, 'Diana', people.ceo))
    await core.upsertPerson(person(people.manager, 'Marcos', people.director))
    await core.upsertPerson(
      person(people.analyst, 'Lara', people.manager, { positionId: positions.mid, teamId: teams.product }),
    )
    await core.upsertPerson(
      person(people.peer, 'Pedro', people.manager, { positionId: positions.senior, teamId: teams.product }),
    )
    await core.upsertPerson(person(bia, 'Bia', people.director, { positionId: positions.senior }))
    await core.upsertPerson(person(people.peopleTeam, 'Luana', people.ceo))
    await core.upsertPerson(person(people.payroll, 'Paula', people.ceo))
    await core.writeField(people.analyst, 'salary', '7000.00')
    await core.writeField(people.peer, 'salary', '9000.00')
    await core.writeField(bia, 'salary', '11000.00')
    await core.appendEvent({
      personId: people.analyst,
      type: 'hired',
      occurredAt: '2024-03-01T12:00:00Z',
      source: 'recruiting',
      tier: 'general',
      summary: 'Contratada como Analista Pleno',
      ref: null,
    })
    await core.appendEvent({
      personId: people.analyst,
      type: 'salary_changed',
      occurredAt: '2025-03-01T12:00:00Z',
      source: 'core',
      tier: 'pay',
      summary: 'Reajuste anual de 6.500 para 7.000',
      ref: null,
    })
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.payroll, 'payroll')
    for (const id of [
      people.manager,
      people.director,
      people.analyst,
      people.peer,
      people.peopleTeam,
      people.payroll,
    ]) {
      cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
    }
    gateway = createFakeGateway({
      promotion_proposal: {
        positionId: positions.senior,
        seniorityId: null,
        teamId: null,
        leaderId: null,
        effectiveDate: null,
        payChange: true,
        summary:
          'Lara assumiu os relatórios do time e lidera a integração nova. Está há quase três anos no cargo.',
      },
    })
    gateway.answer('flow_plan', (planCall: ModelCall<unknown>) => ({
      templateId: /Template (\S+) "Promoção ou mudança de cargo"/.exec(planCall.prompt)?.[1] ?? '',
      templateReason: 'Promoção pedida pela liderança.',
      summary: 'Promoção com mudança de salário.',
      skip: [],
      missing: [],
    }))
    flows = createFlowsModule({ pool, core, gateway, now: () => clock, timeZone: 'America/Sao_Paulo' })
    actions = new AgentActionLog(pool)
    promotion = createPromotionModule({
      engine: flows.engine,
      core,
      gateway,
      actions,
      direct: {
        userByEmail: async (email) => `U-${email}`,
        direct: async (userId, message) => {
          told.push({ userId, message })
          return { channel: `D-${userId}`, ts: `${told.length}.000` }
        },
      },
    })
    app = createApp({ config, core, sessions, flows, promotion })
    expect(await flows.engine.seedStarters()).toBe(1)
  })

  afterAll(async () => {
    await close()
  })

  it('runs a promotion from the leader request to the new salary, with pay kept from the leaders', async () => {
    const text = 'Quero promover a Lara para Analista Sênior, com aumento.'
    for (const who of [people.peer, people.analyst]) {
      expect(
        (
          await call(who, 'POST', '/api/flows/requests', {
            kind: 'position_change',
            personId: people.analyst,
            text,
          })
        ).status,
      ).toBe(403)
    }
    const opened = await call(people.manager, 'POST', '/api/flows/requests', {
      kind: 'position_change',
      personId: people.analyst,
      text,
    })
    expect(opened.status).toBe(201)
    const id = opened.body.request.id as string
    expect(opened.body.request).toMatchObject({
      status: 'awaiting_plan_approval',
      subjectRef: `position_change:${people.analyst}`,
    })
    expect((await call(people.analyst, 'GET', `/api/flows/requests/${id}`)).status).toBe(404)

    expect((await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/plan/approve`)).status).toBe(200)
    let steps = await stepsOf(id)
    expect(steps.proposal).toMatchObject({
      status: 'awaiting_approval',
      output: {
        from: { positionId: positions.mid, teamId: teams.product, leaderId: people.manager },
        to: { positionId: positions.senior, teamId: teams.product, leaderId: people.manager },
        effectiveDate: '2027-02-01',
        payChange: true,
        history: [{ date: '2024-03-01', text: 'Contratada como Analista Pleno' }],
      },
    })
    const prompt = gateway.calls.find((item) => item.feature === 'promotion_proposal')?.prompt ?? ''
    expect(prompt).toContain('Contratada como Analista Pleno')
    expect(prompt).not.toContain('7.000')
    expect(prompt).not.toContain('7000')

    expect((await call(people.analyst, 'GET', `/api/promotion/${id}`)).status).toBe(404)
    expect((await call(people.peer, 'GET', `/api/promotion/${id}`)).status).toBe(404)
    expect((await call(people.manager, 'GET', `/api/promotion/${id}`)).body).toMatchObject({
      ask: { by: { id: people.manager, name: 'Marcos' }, source: 'web', text },
      fromNames: { position: 'Analista', seniority: 'Pleno', team: 'Produto', leader: 'Marcos' },
      toNames: { position: 'Analista', seniority: 'Sênior', team: 'Produto', leader: 'Marcos' },
      history: [{ date: '2024-03-01', text: 'Contratada como Analista Pleno' }],
      approvedBy: null,
      leadership: { id: people.director, name: 'Diana' },
      leadershipDecision: 'none',
      canCorrect: false,
    })
    expect((await call(people.director, 'GET', `/api/promotion/${id}`)).body).toMatchObject({
      leadershipDecision: 'own',
      canCorrect: false,
    })
    expect((await call(people.peopleTeam, 'GET', `/api/promotion/${id}`)).body).toMatchObject({
      leadershipDecision: 'instead',
      canCorrect: true,
    })
    expect(
      (await call(people.manager, 'PUT', `/api/promotion/${id}/proposal`, { teamId: teams.data })).status,
    ).toBe(403)
    expect(
      (await call(people.payroll, 'PUT', `/api/promotion/${id}/proposal`, { teamId: teams.data })).status,
    ).toBe(403)
    expect(
      (await call(people.peopleTeam, 'PUT', `/api/promotion/${id}/proposal`, { leaderId: people.analyst }))
        .status,
    ).toBe(422)
    const corrected = await call(people.peopleTeam, 'PUT', `/api/promotion/${id}/proposal`, {
      teamId: teams.data,
    })
    expect(corrected.status).toBe(200)
    expect(corrected.body).toMatchObject({
      status: 'proposal',
      changes: ['Cargo: Analista (Pleno) para Analista (Sênior)', 'Time: Produto para Dados'],
      effectiveDate: '2027-02-01',
      payChange: true,
    })

    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/proposal/approve`)).status,
    ).toBe(200)
    steps = await stepsOf(id)
    expect(steps.leadership).toMatchObject({ status: 'awaiting_approval', dueDate: '2027-01-12' })
    expect(
      (await call(people.manager, 'POST', `/api/flows/requests/${id}/steps/leadership/approve`)).status,
    ).toBe(403)
    expect(
      (await call(people.director, 'POST', `/api/flows/requests/${id}/steps/leadership/approve`)).status,
    ).toBe(200)
    steps = await stepsOf(id)
    expect(steps.tell).toMatchObject({ status: 'waiting', assigneeId: people.manager, dueDate: '2027-01-31' })
    expect(steps.apply?.status).toBe('pending')
    expect(steps.pay?.status).toBe('pending')

    clock = new Date('2027-02-01T12:00:00Z')
    await flows.engine.tick()
    steps = await stepsOf(id)
    expect(steps.apply).toMatchObject({ status: 'done', output: { changed: ['positionId', 'teamId'] } })
    expect(steps.notify?.status).toBe('done')
    expect(steps.pay).toMatchObject({ status: 'awaiting_approval', output: { recorded: false } })
    expect(await core.getPerson(people.analyst)).toMatchObject({
      positionId: positions.senior,
      teamId: teams.data,
      leaderId: people.manager,
    })
    const managerSees = await core.listEvents(viewer(people.manager), people.analyst)
    expect(managerSees.map((event) => event.type)).toEqual(
      expect.arrayContaining(['position_changed', 'team_changed', 'hired']),
    )
    expect(managerSees.find((event) => event.type === 'position_changed')?.summary).toBe(
      'Cargo: Analista · Senioridade: Sênior',
    )
    expect(told.map((item) => item.userId)).toEqual(['U-lara@example.com', 'U-marcos@example.com'])
    expect(told[0]?.message.text).toContain('cargo Analista (Sênior), time Dados, liderança de Marcos')
    expect(JSON.stringify(told)).not.toContain('R$')

    expect((await call(people.manager, 'GET', `/api/promotion/${id}/pay`)).status).toBe(403)
    expect(
      (await call(people.manager, 'PUT', `/api/promotion/${id}/salary`, { salary: '9.500,00' })).status,
    ).toBe(403)
    const pay = await call(people.payroll, 'GET', `/api/promotion/${id}/pay`)
    expect(pay.body).toEqual({
      current: 'R$ 7.000,00',
      band: { low: 'R$ 9.000,00', high: 'R$ 11.000,00', people: 2 },
    })
    await expect(
      flows.engine.approveStep(viewer(people.payroll, 'payroll'), id, 'pay'),
    ).rejects.toMatchObject({ code: 'invalid_input' })
    expect(
      (await call(people.payroll, 'PUT', `/api/promotion/${id}/salary`, { salary: 'nove mil' })).status,
    ).toBe(422)
    const recorded = await call(people.payroll, 'PUT', `/api/promotion/${id}/salary`, { salary: '9.500,00' })
    expect(recorded).toMatchObject({ status: 200, body: { salary: 'R$ 9.500,00' } })
    expect(await core.readField(viewer(people.payroll, 'payroll'), people.analyst, 'salary', 'test')).toBe(
      '9500.00',
    )
    const kept = await core.readField(
      viewer(people.payroll, 'payroll'),
      people.analyst,
      'salary_history',
      'test',
    )
    expect(JSON.parse(kept ?? '[]')).toMatchObject([
      { amount: '7000.00' },
      { amount: '9500.00', reason: 'promotion' },
    ])
    steps = await stepsOf(id)
    expect(steps.pay?.status).toBe('done')
    expect(
      (await call(people.payroll, 'PUT', `/api/promotion/${id}/salary`, { salary: '9.600,00' })).status,
    ).toBe(409)

    const asLeaders = JSON.stringify([
      await call(people.manager, 'GET', `/api/flows/requests/${id}`),
      await call(people.director, 'GET', `/api/flows/requests/${id}`),
      await call(people.manager, 'GET', `/api/promotion/${id}`),
      await call(people.director, 'GET', `/api/promotion/${id}`),
      await core.listEvents(viewer(people.manager), people.analyst),
      await actions.list(requestRef(id)),
    ])
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, '<time>')
    for (const value of ['9500', '9.500', '7000', '7.000', '9.000', '11.000'])
      expect(asLeaders).not.toContain(value)
    expect(asLeaders).not.toContain('salary_changed')
    const own = await core.listEvents(viewer(people.analyst), people.analyst)
    expect(own.filter((event) => event.type === 'salary_changed')).toHaveLength(2)

    expect(
      (await call(people.manager, 'POST', `/api/flows/requests/${id}/steps/tell/complete`, {})).status,
    ).toBe(200)
    expect((await flows.engine.requestOf(id))?.status).toBe('done')
    expect((await call(people.payroll, 'GET', `/api/promotion/${id}`)).body).toMatchObject({ status: 'done' })
  })

  it('takes the request in Slack, asks each approver in a direct message and takes the salary as a reply', async () => {
    clock = new Date('2027-03-02T12:00:00Z')
    await core.upsertPerson(person(bruno, 'Bruno', people.manager, { positionId: positions.mid }))
    await core.writeField(bruno, 'salary', '6800.00')
    gateway.answer('promotion_proposal', {
      positionId: positions.senior,
      seniorityId: null,
      teamId: null,
      leaderId: people.director,
      effectiveDate: '2027-03-16',
      payChange: true,
      summary: 'Bruno conduz as entregas do time.',
    })
    const direct: { userId: string; message: SlackMessage }[] = []
    const threads = new SlackThreads(pool)
    const door = promotionSlack({
      service: promotion.service,
      engine: flows.engine,
      core,
      gateway,
      actions,
      viewerOf: (personId) => sessions.viewerOf(personId),
    })
    const notices: PhoneNotice[] = []
    const flowSlack = new FlowSlack({
      phone: async (notice) => {
        notices.push(notice)
      },
      engine: flows.engine,
      core,
      direct: {
        userByEmail: async (email) => `U-${email}`,
        direct: async (userId, message) => {
          direct.push({ userId, message })
          return { channel: `D-${userId}`, ts: `${direct.length}.000` }
        },
      },
      threads,
      roles: sessions,
      kinds: [door.kind],
    })
    const steps = flowSlack.handler()
    gateway.answer('flow_slack_person', (pickCall: ModelCall<unknown>) => ({
      personId: pickCall.prompt.includes('Bruno') ? bruno : null,
    }))
    const manager = viewer(people.manager)
    const luana = viewer(people.peopleTeam, 'people_team')
    const paula = viewer(people.payroll, 'payroll')

    let failure: unknown
    await door.handler.start(viewer(people.peer), 'Quero promover o Bruno').catch((error) => {
      failure = error
    })
    expect(door.handler.failure(failure)?.text).toBe(flowSlackText.whoIsIt)
    const started = await door.handler.start(
      manager,
      'Quero promover o Bruno a sênior, com a Diana na liderança.',
    )
    expect(started.subjectRef).toBe(`position_change:${bruno}`)
    expect(started.messages[0]?.text).toContain('Abri o pedido de mudança de Bruno')
    const id = (await flows.engine.ofPerson('position_change', bruno))[0]?.id as string

    expect(await flowSlack.dispatch()).toBe(1)
    await steps.choose(luana, `flowstep:${id}:plan:0:${people.peopleTeam}`, 'approve')
    expect(await flowSlack.dispatch()).toBe(1)
    const proposal = direct[1]?.message.text ?? ''
    expect(proposal).toContain('Espera a sua aprovação: Proposta.')
    expect(proposal).toContain('Cargo: Analista (Pleno) para Analista (Sênior)')
    expect(proposal).toContain('Liderança: Marcos para Diana')
    expect(proposal).toContain('A partir de 16/3')
    expect(proposal).toContain('Por quê: Bruno conduz as entregas do time.')
    expect(await door.handler.update(started.subjectRef, started.status)).toMatchObject({
      status: 'proposal:2027-03-16',
    })

    await steps.choose(luana, `flowstep:${id}:proposal:1:${people.peopleTeam}`, 'approve')
    expect(await flowSlack.dispatch()).toBe(1)
    expect(direct[2]?.userId).toBe('U-diana@example.com')
    expect(direct[2]?.message.text).toContain('Espera a sua aprovação: Aprovação da liderança.')
    await steps.choose(viewer(people.director), `flowstep:${id}:leadership:1:${people.director}`, 'approve')
    expect(await flowSlack.dispatch()).toBe(1)
    expect(direct[3]?.userId).toBe('U-marcos@example.com')
    expect(direct[3]?.message.text).toContain('Com você: Contar à pessoa.')
    expect(direct.map((item) => item.userId)).not.toContain('U-bruno@example.com')

    clock = new Date('2027-03-16T12:00:00Z')
    await flows.engine.tick()
    expect(await flowSlack.dispatch()).toBe(1)
    const payMessage = direct[4]
    expect(payMessage?.userId).toBe('U-paula@example.com')
    expect(notices.map((notice) => `U-${notice.email}`)).toEqual(direct.map((item) => item.userId))
    expect(notices.map((notice) => notice.path)).toEqual(['/decide', '/decide', '/', '/', '/decide'])
    expect(payMessage?.message.text).toContain('Salário atual: R$ 6.800,00')
    expect(payMessage?.message.text).toContain('No cargo novo hoje: R$ 9.000,00 a R$ 11.000,00')
    expect(JSON.stringify(direct.slice(0, 4))).not.toContain('R$')

    const payRef = `flowstep:${id}:pay:1:${people.payroll}`
    expect(await steps.awaitingReply(payRef)).toBe(true)
    expect(await steps.reply(paula, payRef, 'oito mil')).toMatchObject({
      status: 'asked',
      messages: [{ text: expect.stringContaining('Não achei o valor') }],
    })
    let early: unknown
    await steps.choose(paula, payRef, 'approve').catch((error) => {
      early = error
    })
    expect(early).toBeInstanceOf(FlowError)
    expect(steps.failure(early)?.text).toBe(flowSlackText.needsAnswer)
    expect(await steps.reply(paula, payRef, 'R$ 8.200,00')).toMatchObject({
      status: 'closed',
      messages: [{ text: expect.stringContaining('R$ 8.200,00') }],
    })
    expect(await core.readField(paula, bruno, 'salary', 'test')).toBe('8200.00')
    expect(await steps.awaitingReply(payRef)).toBe(false)
    expect(await door.handler.update(started.subjectRef, 'approved:2027-03-16')).toMatchObject({
      status: 'applied',
    })
  })
  it('skips the payroll step when the pay does not change, and keeps pay values out of the summary', async () => {
    clock = new Date('2027-04-05T12:00:00Z')
    await core.upsertPerson(
      person(carla, 'Carla', people.manager, { positionId: positions.mid, teamId: teams.product }),
    )
    gateway.answer('promotion_proposal', {
      positionId: null,
      seniorityId: null,
      teamId: teams.data,
      leaderId: null,
      effectiveDate: '2027-04-12',
      payChange: false,
      summary: 'Carla passa para Dados; hoje ganha R$ 6.000,00 e segue com 6 mil.',
    })
    const manager = viewer(people.manager)
    const request = await flows.engine.startFromViewer(viewer(people.director), {
      kind: 'position_change',
      text: 'A Carla vai para o time de Dados, sem mudança de salário.',
      personId: carla,
    })
    await flows.engine.approvePlan(viewer(people.peopleTeam, 'people_team'), request.id)
    let steps = await stepsOf(request.id)
    expect(steps.proposal?.output).toMatchObject({
      payChange: false,
      summary: 'Carla passa para Dados; hoje ganha [valor] e segue com [valor].',
    })
    await flows.engine.approveStep(viewer(people.peopleTeam, 'people_team'), request.id, 'proposal')
    gateway.answer('promotion_proposal', {
      positionId: null,
      seniorityId: null,
      teamId: null,
      leaderId: null,
      effectiveDate: null,
      payChange: false,
      summary: 'Carla passa para Dados porque os relatórios mudaram de time.',
    })
    await flows.engine.rejectStep(viewer(people.ceo), request.id, 'leadership', 'Falta explicar o motivo.')
    steps = await stepsOf(request.id)
    expect(steps.proposal).toMatchObject({
      status: 'awaiting_approval',
      feedback: 'Falta explicar o motivo.',
      output: {
        to: { teamId: teams.data },
        effectiveDate: '2027-04-12',
        summary: 'Carla passa para Dados porque os relatórios mudaram de time.',
        approvedBy: null,
      },
    })
    expect(steps.leadership?.status).toBe('pending')
    const redraft = gateway.calls.filter((item) => item.feature === 'promotion_proposal').at(-1)?.prompt ?? ''
    expect(redraft).toContain('Proposal so far: Cargo: Analista (Pleno); Time: Dados; Liderança: Marcos')
    expect(redraft).toContain('Correction: Falta explicar o motivo.')
    const luana = viewer(people.peopleTeam, 'people_team')
    expect((await promotion.service.details(luana, request.id)).adjustment).toBe('Falta explicar o motivo.')
    expect((await promotion.service.details(manager, request.id)).adjustment).toBeNull()
    await flows.engine.approveStep(luana, request.id, 'proposal')
    expect((await stepsOf(request.id)).leadership?.status).toBe('awaiting_approval')
    await expect(flows.engine.approveStep(manager, request.id, 'leadership')).rejects.toMatchObject({
      code: 'forbidden',
    })
    await expect(
      flows.engine.approveStep(viewer(people.director), request.id, 'leadership'),
    ).rejects.toMatchObject({ code: 'forbidden' })
    await flows.engine.approveStep(viewer(people.ceo), request.id, 'leadership')
    await flows.engine.completeStep(manager, request.id, 'tell', null)
    clock = new Date('2027-04-12T12:00:00Z')
    await flows.engine.tick()
    steps = await stepsOf(request.id)
    expect(steps.apply).toMatchObject({ status: 'done', output: { changed: ['teamId'] } })
    expect(steps.pay).toMatchObject({ status: 'skipped', note: 'Sem mudança de salário.' })
    expect((await flows.engine.requestOf(request.id))?.status).toBe('done')
    expect(await core.readField(viewer(people.payroll, 'payroll'), carla, 'salary', 'test')).toBeNull()
  })
})
