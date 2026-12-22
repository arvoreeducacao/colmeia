import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway } from '../agents/fake-gateway.js'
import type { ModelCall } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Role, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import type { RequestView } from '../flows/engine.js'
import { createFlowsModule, type FlowsModule } from '../flows/index.js'
import { createFakeCalendar } from '../recruiting/ports.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { type ExitEmailOutput, exitEmailOutputSchema, withLastDay } from './emails.js'
import { createOffboardingModule, type OffboardingModule } from './index.js'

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
const helena = viewer(people.peopleTeam, 'people_team')
const marcos = viewer(people.manager)
const HOME = 'lara@home.example.org'
const READY = 'Oi, Lara! O texto já está completo.'

const output = (patch: Partial<ExitEmailOutput>): ExitEmailOutput =>
  exitEmailOutputSchema.parse({ draft: '', lastDay: '2027-01-20', ...patch })

describe('the last day in the text', () => {
  it('moves with the exit, together with the day of the payment', () => {
    const moved = withLastDay(
      output({ draft: 'Último dia: 20/01/2027. Pagamento até 30/01/2027. Exame em 05/01/2027.' }),
      '2027-01-30',
    )
    expect(moved).toMatchObject({
      lastDay: '2027-01-30',
      draft: 'Último dia: 30/01/2027. Pagamento até 09/02/2027. Exame em 05/01/2027.',
    })
  })
})

describe.skipIf(!testDatabaseUrl)('the e-mails of the exit', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let flows: FlowsModule
  let offboarding: OffboardingModule
  let app: ReturnType<typeof createApp>
  let clock = new Date('2027-01-11T12:00:00Z')
  let connected = true
  let mailFails = false
  let contract: string | null = 'CLT'
  const cookies = new Map<string, string>()
  const sent: { from: string; to: string; subject: string; body: string }[] = []

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  const approve = (id: string, key: string, body: unknown = {}, as: string = people.peopleTeam) =>
    call(as, 'POST', `/api/offboarding/${id}/emails/${key}/approve`, body)
  const stepOf = async (id: string, key: string) => {
    const step = (await flows.engine.stepsOf(id)).find((item) => item.key === key)
    if (!step) throw new Error(`no step ${key}`)
    return step
  }
  const emailOf = async (id: string, key: string) =>
    exitEmailOutputSchema.parse((await stepOf(id, key)).output)
  const confirmContact = (id: string) =>
    call(people.peopleTeam, 'PUT', `/api/offboarding/${id}/contact`, { email: HOME })

  const dismiss = async () => {
    const started = await call(people.manager, 'POST', '/api/offboarding/requests', {
      personIds: [people.analyst],
      text: 'Reestruturação do time',
      lastDay: '2027-01-20',
    })
    const id = started.body.created[0].requestId as string
    await flows.engine.approvePlan(helena, id)
    await flows.engine.approveStep(helena, id, 'exit')
    return id
  }
  const askToLeave = async () => {
    const { reasons } = (await call(people.peopleTeam, 'GET', '/api/offboarding/reasons')).body
    const reasonId = reasons.find(
      (item: { name: string }) => item.name === 'Outra oportunidade de trabalho',
    ).id
    await offboarding.register.changeSettings(helena, { ownAsks: true })
    await call(people.analyst, 'POST', '/api/offboarding/mine', {
      lastDay: '2027-02-10',
      reasonId,
      comment: null,
      email: HOME,
    })
    const [request] = await flows.engine.openOfPerson('offboarding', people.analyst)
    if (!request) throw new Error('no request')
    await flows.engine.approvePlan(helena, request.id)
    await flows.engine.approveStep(helena, request.id, 'exit')
    return request.id
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    const sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.manager, 'Marcos', people.ceo))
    await core.upsertPerson(person(people.analyst, 'Lara', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Helena', people.ceo))
    await core.upsertPerson(person(people.payroll, 'Paula', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.payroll, 'payroll')
    await sessions.grantRole(people.ceo, 'admin')
    for (const id of [people.ceo, people.manager, people.analyst, people.peopleTeam, people.payroll])
      cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
    const gateway = createFakeGateway({
      offboarding_exit: {
        exitType: 'Demissão pela empresa',
        reason: 'Reestruturação do time',
        lastDay: '2027-01-20',
        notice: 'paid',
      },
      offboarding_conversation: { points: ['Agradeça', 'Diga o último dia', 'Explique os próximos passos'] },
    })
    gateway.answer('flow_plan', (planCall: ModelCall<unknown>) => ({
      templateId: /Template (\S+) "Desligamento"/.exec(planCall.prompt)?.[1] ?? '',
      templateReason: 'Desligamento CLT.',
      summary: 'Resumo do pedido.',
      skip: [],
      missing: [],
    }))
    flows = createFlowsModule({ pool, core, gateway, now: () => clock, timeZone: 'America/Sao_Paulo' })
    offboarding = createOffboardingModule({
      pool,
      vault,
      roles: sessions,
      engine: flows.engine,
      core,
      gateway,
      actions: new AgentActionLog(pool),
      calendar: createFakeCalendar(),
      timeZone: 'America/Sao_Paulo',
      now: () => clock,
      contractType: async () => contract,
      personalMail: {
        ready: async () => connected,
        send: async (message) => {
          if (mailFails) throw new Error('the mailbox said no')
          sent.push(message)
        },
      },
    })
    await flows.engine.seedStarters()
    app = createApp({ config, sessions, core, flows, offboarding })
  })

  beforeEach(async () => {
    for (const open of await flows.engine.openOfPerson('offboarding', people.analyst))
      await flows.engine.cancel(helena, open.id, 'Fim do teste')
    await core.upsertPerson(person(people.analyst, 'Lara', people.manager))
    clock = new Date('2027-01-11T12:00:00Z')
    connected = true
    mailFails = false
    contract = 'CLT'
    sent.length = 0
  })

  afterAll(async () => {
    await close?.()
  })

  it('writes nothing to who was dismissed before the conversation is confirmed', async () => {
    const id = await dismiss()
    expect(await stepOf(id, 'severance_email')).toMatchObject({
      status: 'waiting',
      output: null,
      note: 'Espera a confirmação da conversa de desligamento.',
    })
    await confirmContact(id)
    expect((await approve(id, 'severance_email', { text: READY })).status).toBe(409)
    expect(sent).toEqual([])

    await flows.engine.completeStep(marcos, id, 'conversation', null)
    const step = await stepOf(id, 'severance_email')
    expect(step.status).toBe('awaiting_approval')
    const { draft } = await emailOf(id, 'severance_email')
    expect(draft).toContain('Oi, Lara!')
    expect(draft).toContain('O seu último dia é 20/01/2027.')
    expect(draft).toContain('até 30/01/2027')
    expect(draft).not.toContain('{')
    expect(sent).toEqual([])
  })

  it('does not send when the conversation stayed out of the plan', async () => {
    const id = await dismiss()
    await flows.engine.skipStep(helena, id, 'conversation', 'Não vai acontecer')
    expect(await stepOf(id, 'severance_email')).toMatchObject({ status: 'skipped', output: null })
  })

  it('leaves only after the people team reads, with the text complete and the address confirmed', async () => {
    const id = await dismiss()
    await flows.engine.completeStep(marcos, id, 'conversation', null)
    await expect(flows.engine.approveStep(helena, id, 'severance_email')).rejects.toMatchObject({
      code: 'invalid_state',
    })
    expect((await approve(id, 'severance_email', { text: READY }, people.manager)).status).toBe(403)
    expect((await approve(id, 'severance_email', { text: READY }, people.payroll)).status).toBe(403)
    expect((await approve(id, 'severance_email', { text: READY }, people.ceo)).status).toBe(403)
    expect(await approve(id, 'severance_email')).toEqual({ status: 422, body: { error: 'unfinished' } })
    expect(await approve(id, 'severance_email', { text: READY })).toEqual({
      status: 409,
      body: { error: 'contact_missing' },
    })
    await confirmContact(id)
    connected = false
    expect(await approve(id, 'severance_email', { text: READY })).toEqual({
      status: 409,
      body: { error: 'mailbox_missing' },
    })
    expect(sent).toEqual([])

    connected = true
    expect((await approve(id, 'severance_email', { text: READY })).status).toBe(200)
    expect(sent).toEqual([
      { from: people.peopleTeam, to: HOME, subject: 'Os próximos passos da sua saída', body: READY },
    ])
    const step = await stepOf(id, 'severance_email')
    expect(step).toMatchObject({ status: 'done', output: { sentAt: clock.toISOString() } })
    expect(JSON.stringify(step)).not.toContain(HOME)
    expect((await approve(id, 'severance_email', { text: READY })).status).toBe(409)
    expect(sent).toHaveLength(1)
  })

  it('hides the text from the leader', async () => {
    const id = await dismiss()
    await flows.engine.completeStep(marcos, id, 'conversation', null)
    const read = async (as: string) => {
      const { steps } = (await call(as, 'GET', `/api/flows/requests/${id}`)).body as RequestView
      return steps.find((step) => step.key === 'severance_email')?.output as { draft: string | null }
    }
    expect((await read(people.peopleTeam)).draft).toContain('Oi, Lara!')
    expect(await read(people.manager)).toMatchObject({ draft: null, sentAt: null })
  })

  it('shows payroll the state of each e-mail, and leaves the decision to the people team', async () => {
    const id = await dismiss()
    await flows.engine.completeStep(marcos, id, 'conversation', null)
    const { status, body } = await call(people.payroll, 'GET', `/api/flows/requests/${id}`)
    expect(status).toBe(200)
    const emails = (body as RequestView).steps.filter((step) => step.definition.action === 'draft_email')
    expect(emails).toHaveLength(2)
    expect(emails.find((step) => step.key === 'severance_email')?.status).toBe('awaiting_approval')
    for (const step of emails) expect(step).toMatchObject({ canDecide: false, canAct: false })
  })

  it('does not wait for the conversation when the person asked to leave, and sends the doubts on the last day', async () => {
    const id = await askToLeave()
    expect((await stepOf(id, 'severance_email')).status).toBe('awaiting_approval')
    expect((await stepOf(id, 'conversation')).status).toBe('waiting')
    expect((await approve(id, 'severance_email', { text: READY })).status).toBe(200)
    expect(sent).toHaveLength(1)

    expect((await stepOf(id, 'questions_email')).status).toBe('pending')
    clock = new Date('2027-02-08T12:00:00Z')
    await flows.engine.tick()
    expect((await stepOf(id, 'questions_email')).status).toBe('awaiting_approval')
    expect((await approve(id, 'questions_email', { text: READY })).status).toBe(200)
    expect(await stepOf(id, 'questions_email')).toMatchObject({
      status: 'waiting',
      wakeAt: '2027-02-10T12:00:00.000Z',
    })
    expect((await approve(id, 'questions_email', { text: `${READY} Até logo.` })).status).toBe(200)
    expect(sent).toHaveLength(1)

    clock = new Date('2027-02-10T12:00:00Z')
    await flows.engine.tick()
    expect(sent[1]).toMatchObject({
      to: HOME,
      subject: 'Dúvidas comuns sobre a sua saída',
      body: `${READY} Até logo.`,
    })
    expect((await stepOf(id, 'questions_email')).status).toBe('done')
  })

  it('never sends by itself when the dates pass without a reading', async () => {
    const id = await dismiss()
    await confirmContact(id)
    await flows.engine.completeStep(marcos, id, 'conversation', null)
    expect((await stepOf(id, 'severance_email')).status).toBe('awaiting_approval')
    for (const day of ['2027-01-18', '2027-01-20', '2027-01-21', '2027-02-01', '2027-02-09']) {
      clock = new Date(`${day}T12:00:00Z`)
      await flows.engine.tick()
    }
    expect(sent).toEqual([])
    for (const key of ['severance_email', 'questions_email']) {
      const step = await stepOf(id, key)
      expect(step).toMatchObject({ status: 'awaiting_approval', output: { approvedAt: null, sentAt: null } })
      expect(step.dueDate && step.dueDate < '2027-02-01').toBe(true)
    }
    const listed = (await flows.engine.openWithSteps(helena)).find((request) => request.id === id)
    expect(listed?.steps.find((step) => step.key === 'severance_email')?.canDecide).toBe(true)
  })

  it('writes to who has a service contract with no word of the CLT', async () => {
    contract = 'PJ'
    const id = await dismiss()
    await flows.engine.completeStep(marcos, id, 'conversation', null)
    clock = new Date('2027-01-19T12:00:00Z')
    await flows.engine.tick()
    const steps = await flows.engine.stepsOf(id)
    const drafts = await Promise.all(
      ['severance_email', 'questions_email'].map(async (key) => (await emailOf(id, key)).draft),
    )
    expect(drafts[0]).toContain('encerramento do seu contrato')
    expect(drafts[0]).toContain('20/01/2027')
    const clt = /rescis|exame|FGTS|seguro-desemprego|holerite|30\/01\/2027|30\/1|\bCLT\b|aviso prévio/i
    for (const draft of drafts) expect(draft).not.toMatch(clt)
    expect(JSON.stringify(steps)).not.toMatch(clt)
    expect(steps.some((step) => step.definition.action === 'prepare_severance')).toBe(false)
    const details = (await call(people.peopleTeam, 'GET', `/api/offboarding/${id}`)).body
    expect(details).toMatchObject({ payBy: null, severance: [] })
    await confirmContact(id)
    expect((await approve(id, 'severance_email', { text: READY })).status).toBe(200)
    expect(sent[0]).toMatchObject({ to: HOME, subject: 'Os próximos passos da sua saída' })
  })

  it('says when the record has no contract, and follows the CLT', async () => {
    contract = null
    const started = await call(people.manager, 'POST', '/api/offboarding/requests', {
      personIds: [people.analyst],
      text: 'Reestruturação do time',
      lastDay: '2027-01-20',
    })
    const id = started.body.created[0].requestId as string
    await flows.engine.approvePlan(helena, id)
    expect((await stepOf(id, 'exit')).note).toContain('O cadastro não diz o tipo de contrato')
    expect((await stepOf(id, 'severance')).definition.action).toBe('prepare_severance')
    const page = await call(people.peopleTeam, 'GET', `/api/offboarding/${id}`)
    expect(page.body.payBy).toBe('2027-01-30')
  })

  it('writes again after the people team sends the text back, without sending it', async () => {
    const id = await askToLeave()
    connected = false
    await approve(id, 'severance_email', { text: READY })
    connected = true
    await flows.engine.rejectStep(helena, id, 'severance_email', 'Fale do exame')
    expect((await stepOf(id, 'severance_email')).status).toBe('awaiting_approval')
    expect((await emailOf(id, 'severance_email')).draft).not.toBe(READY)
    expect(sent).toEqual([])
  })

  it('keeps the text when the mailbox fails, to send again or by hand', async () => {
    const id = await askToLeave()
    mailFails = true
    expect((await approve(id, 'severance_email', { text: READY })).status).toBe(200)
    expect(await stepOf(id, 'severance_email')).toMatchObject({
      status: 'waiting',
      output: { draft: READY, approvedAt: null, sentAt: null },
    })
    clock = new Date('2027-01-12T12:00:00Z')
    mailFails = false
    await flows.engine.tick()
    expect(sent).toEqual([])
    expect((await approve(id, 'severance_email')).status).toBe(200)
    expect(sent).toHaveLength(1)
    expect((await stepOf(id, 'severance_email')).status).toBe('done')
  })

  it('lets the people team send by hand', async () => {
    const id = await askToLeave()
    connected = false
    expect((await approve(id, 'severance_email', { text: READY, byHand: true })).status).toBe(200)
    expect(await stepOf(id, 'severance_email')).toMatchObject({
      status: 'done',
      note: 'Aprovado e mandado à mão.',
      output: { draft: READY, sentAt: null },
    })
    expect(sent).toEqual([])
  })
})
