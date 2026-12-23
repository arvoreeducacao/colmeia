import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AccountCut, RevocationHold, RevocationRetry } from '../access/index.js'
import { ExecutorFailure } from '../access/ports.js'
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
import { createFakeRequestBoard } from '../flows/board.js'
import { requestRef } from '../flows/engine.js'
import { createHandoffActions } from '../flows/handoff.js'
import { createFlowsModule, type FlowsModule } from '../flows/index.js'
import { FlowSlack } from '../flows/slack.js'
import { createFakeCalendar } from '../recruiting/ports.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { SlackThreads } from '../slack/threads.js'
import type { SlackMessage } from '../slack/web-api.js'
import { CutoffRunner } from './cutoff.js'
import { type ExitAnswer, type ExitAsk, ExitDesk, type ExitPowers } from './exit-desk.js'
import { LeaverFilesDesk, type UsedFile } from './files.js'
import { createOffboardingModule, type OffboardingModule } from './index.js'
import { MailRoutes } from './mail-route.js'
import { conversationOutputSchema, cutLineSchema } from './model.js'
import type { AccessTaskState } from './service.js'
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

const person = (
  id: string,
  name: string,
  leaderId: string | null,
  startDate: string | null = null,
): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate,
  endDate: null,
})

const viewer = (personId: string, ...roles: Role[]): Viewer => ({ personId, roles: ['employee', ...roles] })

let clock = new Date('2027-01-11T12:00:00Z')
let granted: { systemId: string; name: string }[] = [
  { systemId: 'github', name: 'Repositório de código' },
  { systemId: 'reading', name: 'Plataforma da Árvore' },
]
let revokeTasks: AccessTaskState[] = []
const techBotAsks: { email: string; githubLogin: string | null }[] = []
let techBotSystems: { system: string; state: 'has_access' | 'not_checked' | 'revoked' }[] = []
type Cut = { personId: string; systemId: string; closedBy: string }
const cuts: Cut[] = []
const settled: Cut[] = []
let cutAnswer: (systemId: string) => AccountCut = () => ({ outcome: 'removed' })
let hold: RevocationHold = async () => false
const peopleNotices: { personId: string; text: string }[] = []
let driveFiles: UsedFile[] | Error = []
let approvalStands = true
const retries: { personId: string; skip: readonly string[] }[] = []
let retryAnswer: () => RevocationRetry = () => ({ done: [], failed: [], byHand: [] })
const revocationApprovals: { personId: string; approvedBy: string }[] = []

describe.skipIf(!testDatabaseUrl)('offboarding flow', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let gateway: FakeGateway
  let flows: FlowsModule
  let offboarding: OffboardingModule
  let app: ReturnType<typeof createApp>
  let calendar: ReturnType<typeof createFakeCalendar>
  let sessions: SessionStore
  let actions: AgentActionLog
  const cookies = new Map<string, string>()

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json().catch(() => null) }
  }

  const board = createFakeRequestBoard()
  const payrollDms: { userId: string; text: string }[] = []

  const stepsOf = async (id: string) =>
    Object.fromEntries((await flows.engine.stepsOf(id)).map((step) => [step.key, step]))

  const confirmedExit = async (
    id: string,
    name: string,
    notice: 'worked' | 'paid',
    lastDay: string,
  ): Promise<string> => {
    await core.upsertPerson(person(id, name, people.manager, '2025-03-03'))
    gateway.answer('offboarding_exit', {
      exitType: 'Demissão pela empresa',
      reason: 'Reestruturação do time',
      lastDay,
      notice,
    })
    const opened = await call(people.peopleTeam, 'POST', '/api/flows/requests', {
      kind: 'offboarding',
      personId: id,
      text: `Desligamento de ${name}.`,
    })
    const requestId = opened.body.request.id as string
    const luana = viewer(people.peopleTeam, 'people_team')
    await flows.engine.approvePlan(luana, requestId)
    await flows.engine.approveStep(luana, requestId, 'exit')
    await flows.engine.completeStep(viewer(people.manager), requestId, 'conversation', null, {
      confirmed: true,
    })
    return requestId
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
    await core.upsertPerson(person(people.analyst, 'Lara', people.manager, '2023-03-01'))
    await core.upsertPerson(person(people.peer, 'Pedro', people.manager, '2026-06-01'))
    await core.upsertPerson(person(people.peopleTeam, 'Luana', people.ceo))
    await core.upsertPerson(person(people.payroll, 'Paula', people.ceo))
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
      offboarding_exit: {
        exitType: 'Demissão pela empresa',
        reason: 'Reestruturação do time',
        lastDay: null,
        notice: 'paid',
      },
      offboarding_conversation: {
        points: ['Conte a decisão com clareza.', 'Diga o último dia.', 'Explique os próximos passos.'],
      },
    })
    gateway.answer('flow_plan', (planCall: ModelCall<unknown>) => ({
      templateId: /Template (\S+) "Desligamento"/.exec(planCall.prompt)?.[1] ?? '',
      templateReason: 'Desligamento CLT.',
      summary: 'Desligamento com aviso indenizado.',
      skip: [],
      missing: [],
    }))
    flows = createFlowsModule({ pool, core, gateway, now: () => clock, timeZone: 'America/Sao_Paulo' })
    calendar = createFakeCalendar()
    actions = new AgentActionLog(pool)
    offboarding = createOffboardingModule({
      pool,
      vault,
      roles: sessions,
      engine: flows.engine,
      core,
      gateway,
      actions,
      calendar,
      access: {
        personAccess: async () => ({ pending: [], granted }),
        openTasksFor: async () => revokeTasks,
        cutAccount: async (personId, systemId, closedBy) => {
          cuts.push({ personId, systemId, closedBy })
          return cutAnswer(systemId)
        },
        settleCut: async (personId, systemId, closedBy) => {
          settled.push({ personId, systemId, closedBy })
        },
        holdRevocations: (next) => {
          hold = next
        },
        approveRevocations: async (personId, approvedBy) => {
          revocationApprovals.push({ personId, approvedBy })
          return { done: 0, failed: 0 }
        },
        failedRevocations: async () => ({
          approved: approvalStands,
          failed: revokeTasks
            .filter((task) => task.state === 'error')
            .map((task) => ({ systemId: task.systemId, name: task.systemId, reason: task.error ?? '' })),
        }),
        retryFailedRevocations: async (personId, skip) => {
          retries.push({ personId, skip })
          return retryAnswer()
        },
      },
      techBot: {
        bot: {
          ask: async (target) => {
            techBotAsks.push(target)
            return `thread-${techBotAsks.length}`
          },
          result: async () => ({ audited: true, systems: techBotSystems, manual: [] }),
        },
        githubLogin: async () => 'lara-dev',
      },
      files: {
        read: async () => {
          if (driveFiles instanceof Error) throw driveFiles
          return driveFiles
        },
      },
      timeZone: 'America/Sao_Paulo',
      now: () => clock,
      baseUrl: 'https://people.example.com',
      notify: async (personId, text) => {
        peopleNotices.push({ personId, text })
      },
    })
    flows.engine.addActions(
      'offboarding',
      offboarding.service.withRevocationApproval(
        createHandoffActions(
          {
            core,
            steps: (requestId) => flows.engine.stepsOf(requestId),
            roles: sessions,
            board,
            itBoard: 'it',
            direct: {
              userByEmail: async (email) => `U-${email}`,
              direct: async (userId, message) => {
                payrollDms.push({ userId, text: message.text })
                return { channel: `D-${userId}`, ts: `${payrollDms.length}.0` }
              },
            },
            timeZone: 'America/Sao_Paulo',
          },
          'offboarding',
        ),
      ),
    )
    app = createApp({ config, core, sessions, flows, offboarding })
    expect(await flows.engine.seedStarters()).toBe(2)
  })

  afterAll(async () => {
    await close()
  })

  it('runs an offboarding from the leader request to the last day, with the person kept out until the conversation', async () => {
    const text = 'Preciso desligar a Lara por reestruturação do time, com aviso indenizado.'
    expect(
      (
        await call(people.peer, 'POST', '/api/flows/requests', {
          kind: 'offboarding',
          personId: people.analyst,
          text,
        })
      ).status,
    ).toBe(403)
    const opened = await call(people.manager, 'POST', '/api/flows/requests', {
      kind: 'offboarding',
      personId: people.analyst,
      text,
    })
    expect(opened.status).toBe(201)
    const id = opened.body.request.id as string
    expect(opened.body.request).toMatchObject({
      status: 'awaiting_plan_approval',
      subjectRef: `offboarding:${people.analyst}`,
    })
    expect((await call(people.analyst, 'GET', `/api/flows/requests/${id}`)).status).toBe(404)
    expect((await call(people.analyst, 'GET', '/api/flows/requests')).body.requests).toEqual([])
    expect((await call(people.director, 'GET', `/api/flows/requests/${id}`)).status).toBe(200)

    expect((await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/plan/approve`)).status).toBe(200)
    let steps = await stepsOf(id)
    expect(steps.exit).toMatchObject({
      status: 'awaiting_approval',
      output: { lastDay: '2027-01-18', notice: { kind: 'paid', days: 39 }, approvedBy: null },
    })
    const readable = JSON.stringify(await call(people.manager, 'GET', `/api/flows/requests/${id}`))
    expect(readable).not.toContain('Reestruturação do time')
    expect(readable).not.toContain('Demissão pela empresa')
    expect(JSON.stringify(await actions.list(requestRef(id)))).not.toContain('Reestruturação')

    expect((await call(people.manager, 'GET', `/api/offboarding/${id}`)).status).toBe(403)
    const forPayroll = await call(people.payroll, 'GET', `/api/offboarding/${id}`)
    expect(forPayroll.body).toMatchObject({
      exitType: 'Demissão pela empresa',
      reason: 'Reestruturação do time',
      lastDay: '2027-01-18',
      approved: false,
      payBy: '2027-01-28',
    })
    expect(forPayroll.body.severance).toContain('Multa de 40% do FGTS')
    expect(
      (await call(people.payroll, 'PUT', `/api/offboarding/${id}/exit`, { lastDay: '2027-01-29' })).status,
    ).toBe(403)
    const corrected = await call(people.peopleTeam, 'PUT', `/api/offboarding/${id}/exit`, {
      lastDay: '2027-01-29',
      reason: 'Fim do projeto em que trabalhava',
    })
    expect(corrected.body).toMatchObject({
      lastDay: '2027-01-29',
      reason: 'Fim do projeto em que trabalhava',
    })
    expect(
      (await call(people.peopleTeam, 'PUT', `/api/offboarding/${id}/exit`, { lastDay: 'soon' })).status,
    ).toBe(422)

    expect((await call(people.manager, 'POST', `/api/flows/requests/${id}/steps/exit/approve`)).status).toBe(
      403,
    )
    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/exit/approve`)).status,
    ).toBe(200)
    expect((await flows.engine.requestOf(id))?.anchorDate).toBe('2027-01-29')
    steps = await stepsOf(id)
    expect(steps.exit?.output).toMatchObject({ approvedBy: people.peopleTeam })
    expect(steps.conversation).toMatchObject({ status: 'waiting', assigneeId: people.manager })
    expect(steps.conversation?.output).toMatchObject({ points: expect.any(Array) })
    expect(JSON.stringify(steps.conversation?.output)).toContain('Diga o último dia.')
    expect(steps.exit_interview).toMatchObject({ status: 'waiting' })
    expect(calendar.events).toHaveLength(0)
    expect(steps.end).toMatchObject({ status: 'pending', runsOn: '2027-01-29' })
    expect(steps.revoke).toMatchObject({
      status: 'waiting',
      note: 'Espera conversa de desligamento para preparar o pedido.',
    })

    expect(
      (await call(people.manager, 'POST', `/api/flows/requests/${id}/steps/conversation/complete`, {}))
        .status,
    ).toBe(400)
    expect(cuts).toHaveLength(0)
    expect(
      (
        await call(people.manager, 'POST', `/api/flows/requests/${id}/steps/conversation/complete`, {
          confirmed: true,
        })
      ).status,
    ).toBe(200)
    await offboarding.cutoff?.tick()
    expect(cuts).toEqual([{ personId: people.analyst, systemId: 'google', closedBy: people.manager }])
    expect((await stepsOf(id)).conversation).toMatchObject({
      status: 'done',
      note: 'Marcos confirmou às 09:00.',
      output: {
        cutoff: {
          confirmedByName: 'Marcos',
          lines: [
            { system: 'google', state: 'done', doneAt: '2027-01-11T12:00:00.000Z' },
            { system: 'slack', state: 'pending', at: '2027-01-11T13:00:00.000Z' },
          ],
        },
      },
    })
    expect(await hold(people.analyst, 'slack')).toBe(true)
    expect(await hold(people.analyst, 'google')).toBe(false)
    expect(await hold(people.analyst, 'github')).toBe(false)
    expect((await stepsOf(id)).inform).toMatchObject({ status: 'awaiting_approval' })
    clock = new Date('2027-01-11T13:00:00Z')
    await offboarding.cutoff?.tick()
    await offboarding.cutoff?.tick()
    expect(cuts.map((cut) => cut.systemId)).toEqual(['google', 'slack'])
    expect(peopleNotices).toHaveLength(0)
    clock = new Date('2027-01-11T13:30:00Z')
    await flows.engine.tick()
    steps = await stepsOf(id)
    expect(steps.exit_interview).toMatchObject({ status: 'done' })
    expect(steps.payroll_conversation).toMatchObject({ status: 'done' })
    expect(steps.payroll_conversation?.note).toContain('Conversa de desligamento com o DP em')
    expect(calendar.events).toHaveLength(2)
    expect(calendar.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: 'Conversa de desligamento com o DP · Lara',
          organizerPersonId: people.payroll,
          attendeePersonIds: [people.payroll, people.analyst],
        }),
        expect.objectContaining({
          title: 'Entrevista de saída · Lara',
          startsAt: '2027-01-27T18:00:00.000Z',
          organizerPersonId: people.peopleTeam,
          attendeePersonIds: [people.peopleTeam, people.analyst],
        }),
      ]),
    )
    clock = new Date('2027-01-11T15:00:00Z')
    await flows.engine.tick()
    expect(calendar.events).toHaveLength(2)
    steps = await stepsOf(id)
    expect(steps.inform).toMatchObject({ status: 'awaiting_approval' })
    const informDraft = JSON.stringify(steps.inform?.output)
    expect(informDraft).toContain('Oi, Lara.')
    expect(informDraft).toContain('Entrevista de saída')
    expect(informDraft).toContain('Conversa de desligamento com o DP')
    expect(informDraft).not.toContain('Reestruturação')
    expect(informDraft).not.toContain('Demissão')
    await flows.engine.approveStep(viewer(people.peopleTeam, 'people_team'), id, 'inform')
    expect(payrollDms.map((dm) => dm.userId)).toEqual(['U-lara@example.com'])
    expect(payrollDms[0]?.text).toContain('Seus próximos passos até 29/1')
    payrollDms.length = 0
    steps = await stepsOf(id)
    for (const key of ['revoke', 'benefits', 'leitura_exit'])
      expect(steps[key]?.status).toBe('awaiting_approval')
    expect(steps.leitura_exit?.note).toContain('backoffice da Leitura')
    expect(JSON.stringify(steps.leitura_exit?.output)).toContain('Ex Galhos')
    expect(board.cards).toHaveLength(0)
    expect(payrollDms).toHaveLength(0)
    const payrollViewer = viewer(people.peopleTeam, 'people_team')
    expect(revocationApprovals).toHaveLength(0)
    await flows.engine.approveStep(payrollViewer, id, 'revoke')
    expect(revocationApprovals).toEqual([{ personId: people.analyst, approvedBy: people.peopleTeam }])
    await flows.engine.approveStep(payrollViewer, id, 'benefits')
    await flows.engine.approveStep(payrollViewer, id, 'leitura_exit')
    expect(board.cards).toHaveLength(0)
    expect(payrollDms.map((dm) => dm.userId)).toEqual(['U-paula@example.com'])
    expect(payrollDms[0]?.text).toContain('cancelar Woba e Gympass')
    steps = await stepsOf(id)
    expect(steps.revoke).toMatchObject({ status: 'waiting', note: 'Aprovado. Lembro em 28/2.' })
    for (const key of ['documents', 'equipment']) {
      expect(steps[key]).toMatchObject({ status: 'waiting' })
      expect(
        (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/${key}/complete`, {})).status,
      ).toBe(200)
    }

    clock = new Date('2027-01-29T20:00:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).end).toMatchObject({ status: 'waiting' })
    expect((await core.getPerson(people.analyst))?.status).toBe('active')

    techBotSystems = [
      { system: 'GitHub', state: 'has_access' },
      { system: 'Pritunl', state: 'not_checked' },
    ]
    revokeTasks = [
      { systemId: 'github', action: 'revoke', state: 'open', error: null },
      { systemId: 'reading', action: 'revoke', state: 'error', error: 'A plataforma recusou a conta' },
    ]
    clock = new Date('2027-01-29T21:30:00Z')
    await flows.engine.tick()
    expect(await core.getPerson(people.analyst)).toMatchObject({
      status: 'offboarded',
      endDate: '2027-01-29',
    })
    const events = await core.listEvents(viewer(people.peopleTeam, 'people_team'), people.analyst)
    expect(events.filter((event) => event.type === 'offboarded')).toHaveLength(1)
    steps = await stepsOf(id)
    expect(steps.end).toMatchObject({
      status: 'waiting',
      note: 'Vínculo encerrado. Falta revogar: Repositório de código, Plataforma da Árvore (A plataforma recusou a conta). A Colmeia tenta de novo às 19:30. No bot de saída da engenharia, falta revogar: GitHub. A aprovação é no #offboarding-tech. O bot não conseguiu conferir: Pritunl.',
    })
    expect(techBotAsks).toEqual([{ email: 'lara@example.com', githubLogin: 'lara-dev' }])
    expect(steps.severance).toMatchObject({ status: 'awaiting_approval', output: { payBy: '2027-02-08' } })

    granted = []
    clock = new Date('2027-01-29T22:30:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).end).toMatchObject({
      status: 'waiting',
      note: 'Vínculo encerrado. Falta revogar: reading (A plataforma recusou a conta). A Colmeia tenta de novo às 20:30. No bot de saída da engenharia, falta revogar: GitHub. A aprovação é no #offboarding-tech. O bot não conseguiu conferir: Pritunl.',
    })
    revokeTasks = []
    clock = new Date('2027-01-29T23:30:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).end).toMatchObject({
      status: 'waiting',
      note: 'Vínculo encerrado e os acessos da Colmeia revogados. No bot de saída da engenharia, falta revogar: GitHub. A aprovação é no #offboarding-tech. O bot não conseguiu conferir: Pritunl.',
    })
    techBotSystems = [
      { system: 'GitHub', state: 'revoked' },
      { system: 'Pritunl', state: 'not_checked' },
    ]
    clock = new Date('2027-01-30T00:30:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).end).toMatchObject({
      status: 'done',
      output: { techBotThread: 'thread-1', techBot: techBotSystems },
    })
    expect(techBotAsks).toHaveLength(1)
    expect(
      (await call(people.manager, 'POST', `/api/flows/requests/${id}/steps/severance/approve`)).status,
    ).toBe(403)
    expect(
      (
        await call(people.payroll, 'POST', `/api/flows/requests/${id}/steps/severance/reject`, {
          reason: 'O aviso foi trabalhado, não indenizado.',
        })
      ).status,
    ).toBe(200)
    expect((await stepsOf(id)).severance).toMatchObject({
      status: 'waiting',
      output: { adjust: { text: 'O aviso foi trabalhado, não indenizado.', corrected: false } },
    })
    const asked = await call(people.payroll, 'GET', `/api/offboarding/${id}`)
    expect(asked.body.adjust).toBe('O aviso foi trabalhado, não indenizado.')
    await flows.engine.tick()
    expect((await stepsOf(id)).severance?.status).toBe('waiting')
    const fixed = await call(people.peopleTeam, 'PUT', `/api/offboarding/${id}/exit`, {
      notice: { kind: 'worked', days: 30 },
    })
    expect(fixed.status).toBe(200)
    expect(fixed.body.severance).not.toContain('Aviso prévio indenizado de 39 dias')
    expect((await stepsOf(id)).severance).toMatchObject({
      status: 'awaiting_approval',
      output: { adjust: null, payBy: '2027-02-08' },
    })
    expect((await call(people.payroll, 'GET', `/api/offboarding/${id}`)).body.adjust).toBeNull()
    expect(
      (await call(people.payroll, 'POST', `/api/flows/requests/${id}/steps/severance/approve`)).status,
    ).toBe(200)
    expect(await flows.engine.requestOf(id)).toMatchObject({ status: 'running' })
    for (const key of ['severance_email', 'questions_email'])
      await flows.engine.skipStep(viewer(people.peopleTeam, 'people_team'), id, key, 'Fora deste teste')
    clock = new Date('2027-02-01T13:00:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).benefits?.status).toBe('done')
    expect(payrollDms.at(-1)?.text).toContain('Lembrete: os benefícios e o app da Árvore de Lara')
    clock = new Date('2027-02-28T13:00:00Z')
    await flows.engine.tick()
    expect(board.cards).toHaveLength(0)
    expect(payrollDms.at(-1)).toEqual({
      userId: 'U-luana@example.com',
      text: 'Lembrete: já faz 30 dias da saída de Lara. Pode excluir a conta do Google.',
    })
    expect((await stepsOf(id)).revoke).toMatchObject({
      status: 'done',
      note: 'Lembrete mandado para Gente, no Slack.',
    })
    expect(await flows.engine.requestOf(id)).toMatchObject({ status: 'done' })
    expect(
      await core.readField(viewer(people.peopleTeam, 'people_team'), people.analyst, 'exit_type', 'test'),
    ).toBe('Demissão pela empresa')
    expect(
      await core.readField(viewer(people.peopleTeam, 'people_team'), people.analyst, 'exit_reason', 'test'),
    ).toBe('Fim do projeto em que trabalhava')
  })

  it('opens one offboarding per person when a leader asks for several at once', async () => {
    clock = new Date('2027-02-01T10:00:00Z')
    const first = '00000000-0000-4000-8000-0000000000b1'
    const second = '00000000-0000-4000-8000-0000000000b2'
    await core.upsertPerson(person(first, 'Bia', people.manager, '2024-01-10'))
    await core.upsertPerson(person(second, 'Caio', people.analyst, '2024-02-10'))
    const text = 'Reestruturação do time, último dia no fim do mês.'
    expect(
      (await call(people.peer, 'POST', '/api/offboarding/requests', { personIds: [first], text })).body,
    ).toEqual({
      created: [],
      failed: [{ personId: first, error: 'forbidden' }],
    })
    expect(
      (await call(people.manager, 'POST', '/api/offboarding/requests', { personIds: [first, first], text }))
        .status,
    ).toBe(422)
    const many = await call(people.director, 'POST', '/api/offboarding/requests', {
      personIds: [first, second, people.director],
      text,
    })
    expect(many.status).toBe(201)
    expect(many.body.created.map((item: { personId: string }) => item.personId)).toEqual([first, second])
    expect(many.body.failed).toEqual([{ personId: people.director, error: 'forbidden' }])
    const again = await call(people.director, 'POST', '/api/offboarding/requests', {
      personIds: [first],
      text,
    })
    expect(again.body.created[0].requestId).toBe(many.body.created[0].requestId)
    for (const { requestId } of many.body.created as { requestId: string }[]) {
      expect(await flows.engine.requestOf(requestId)).toMatchObject({
        kind: 'offboarding',
        requestText: text,
      })
      await call(people.peopleTeam, 'POST', `/api/flows/requests/${requestId}/cancel`, {
        reason: 'Teste em lote',
      })
    }
  })

  it('ends the contract at approval when the exit is for just cause', async () => {
    clock = new Date('2027-02-01T11:00:00Z')
    const id = '00000000-0000-4000-8000-0000000000c1'
    await core.upsertPerson(person(id, 'Rui', people.manager, '2025-03-03'))
    gateway.answer('offboarding_exit', () => ({
      exitType: 'Demissão por justa causa',
      reason: 'Falta grave',
      lastDay: null,
      notice: null,
    }))
    const opened = await call(people.peopleTeam, 'POST', '/api/flows/requests', {
      kind: 'offboarding',
      personId: id,
      text: 'Desligamento do Rui por justa causa.',
    })
    const requestId = opened.body.request.id as string
    await call(people.peopleTeam, 'POST', `/api/flows/requests/${requestId}/plan/approve`)
    let steps = await stepsOf(requestId)
    expect(steps.exit?.output).toMatchObject({
      lastDay: '2027-02-01',
      notice: { kind: 'none', days: 0 },
      immediate: true,
    })
    const details = await call(people.payroll, 'GET', `/api/offboarding/${requestId}`)
    expect(details.body.severance).toEqual([
      'Saldo de salário',
      'Férias vencidas, com um terço',
      'Sem 13º proporcional, aviso prévio, multa ou saque do FGTS',
    ])
    await call(people.peopleTeam, 'POST', `/api/flows/requests/${requestId}/steps/exit/approve`)
    await call(people.manager, 'POST', `/api/flows/requests/${requestId}/steps/conversation/complete`, {
      confirmed: true,
    })
    await flows.engine.tick()
    expect(await core.getPerson(id)).toMatchObject({ status: 'offboarded', endDate: '2027-02-01' })
    steps = await stepsOf(requestId)
    expect(steps.end?.status).not.toBe('pending')
    await flows.engine.cancel(viewer(people.peopleTeam, 'people_team'), requestId, 'Teste de justa causa')
    gateway.answer('offboarding_exit', () => ({
      exitType: 'Demissão pela empresa',
      reason: 'Reestruturação do time',
      lastDay: null,
      notice: 'paid',
    }))
  })

  it('clears the exit fields when the people team cancels before the last day', async () => {
    clock = new Date('2027-02-01T12:00:00Z')
    const opened = await call(people.peopleTeam, 'POST', '/api/flows/requests', {
      kind: 'offboarding',
      personId: people.peer,
      text: 'Desligamento do Pedro por fim de contrato.',
    })
    const id = opened.body.request.id as string
    await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/plan/approve`)
    const peopleTeam = viewer(people.peopleTeam, 'people_team')
    expect(await core.readField(peopleTeam, people.peer, 'exit_type', 'test')).toBe('Demissão pela empresa')
    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/cancel`, { reason: 'Ficou no time' }))
        .status,
    ).toBe(200)
    expect(await core.readField(peopleTeam, people.peer, 'exit_type', 'test')).toBeNull()
    expect(await core.readField(peopleTeam, people.peer, 'exit_reason', 'test')).toBeNull()
  })

  it('takes the request in Slack and asks each approver in a direct message', async () => {
    clock = new Date('2027-02-02T12:00:00Z')
    await core.upsertPerson(
      person('00000000-0000-4000-8000-00000000000a', 'Bruno', people.manager, '2025-05-05'),
    )
    const bruno = '00000000-0000-4000-8000-00000000000a'
    const direct: { userId: string; message: SlackMessage }[] = []
    const threads = new SlackThreads(pool)
    const door = offboardingSlack({
      service: offboarding.service,
      mail: offboarding.mail,
      linkTo: offboarding.linkTo,
      engine: flows.engine,
      core,
      gateway,
      actions,
      viewerOf: (id) => sessions.viewerOf(id),
    })
    const flowSlack = new FlowSlack({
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
      personId: pickCall.prompt.includes('Bruno') && !pickCall.prompt.includes('Luana') ? bruno : null,
    }))
    const manager = viewer(people.manager)
    await expect(door.handler.start(viewer(people.peer), 'Quero desligar o Bruno')).rejects.toThrow()
    expect(door.handler.failure(new Error('x'))).toBeNull()

    const started = await door.handler.start(manager, 'Quero desligar o Bruno, ele vai sair por acordo.')
    expect(started.subjectRef).toBe(`offboarding:${bruno}`)
    expect(started.messages[0]?.text).toContain('Abri o pedido de desligamento de Bruno')
    const request = (await flows.engine.ofPerson('offboarding', bruno))[0]
    expect(request).toMatchObject({ source: 'slack', requestedBy: people.manager })
    const id = request?.id as string

    expect(await flowSlack.dispatch()).toBe(1)
    expect(direct[0]?.userId).toBe('U-luana@example.com')
    expect(direct[0]?.message.text).toContain('Espera a sua aprovação: Plano.')
    expect(await flowSlack.dispatch()).toBe(0)
    const planRef = `flowstep:${id}:plan:0:${people.peopleTeam}`
    const luana = viewer(people.peopleTeam, 'people_team')
    expect(await steps.choose(viewer(people.payroll, 'payroll'), planRef, 'approve')).toMatchObject({
      status: 'asked',
    })
    const approvedPlan = await steps.choose(luana, planRef, 'approve')
    expect(approvedPlan).toMatchObject({
      status: 'closed',
      replace: { text: expect.stringContaining('Aprovado') },
    })

    expect(await flowSlack.dispatch()).toBe(1)
    const exitMessage = direct[1]?.message.text ?? ''
    expect(exitMessage).toContain('Tipo: Demissão pela empresa')
    expect(exitMessage).toContain('Motivo: Reestruturação do time')
    expect(direct.map((item) => item.userId)).not.toContain('U-bruno@example.com')
    const exitRef = `flowstep:${id}:exit:1:${people.peopleTeam}`
    expect(await steps.choose(luana, exitRef, 'reject')).toMatchObject({ status: 'reason' })
    await threads.markNotified(exitRef, 'reason')
    expect(await steps.awaitingReply(exitRef)).toBe(true)
    gateway.answer('offboarding_exit', {
      exitType: 'Acordo entre as partes',
      reason: 'Acordo para sair',
      lastDay: '2027-03-05',
      notice: 'worked',
    })
    expect(
      await steps.reply(luana, exitRef, 'É acordo entre as partes, último dia 5 de março'),
    ).toMatchObject({
      status: 'closed',
    })
    const redrafted = (await flows.engine.stepsOf(id)).find((step) => step.key === 'exit')
    expect(redrafted).toMatchObject({
      status: 'awaiting_approval',
      attempts: 2,
      output: { lastDay: '2027-03-05' },
    })
    expect(await flowSlack.dispatch()).toBe(1)
    expect(direct[2]?.message.text).toContain('Tipo: Acordo entre as partes')

    expect(await door.handler.update(started.subjectRef, started.status)).toMatchObject({
      status: 'exit:2027-03-05',
      messages: [{ text: expect.stringContaining('último dia em 5/3') }],
    })
    await steps.choose(luana, `flowstep:${id}:exit:2:${people.peopleTeam}`, 'approve')
    expect(await flowSlack.dispatch()).toBe(3)
    const conversation = direct[3]
    expect(conversation?.userId).toBe('U-marcos@example.com')
    expect(conversation?.message.text).toContain('Roteiro para a conversa:')
    expect(conversation?.message.text).toContain('Confirme aqui só depois de conversar.')
    expect(conversation?.message.text).toContain('às 18h de 5/3')
    expect(JSON.stringify(conversation?.message.blocks)).toContain('"text":"A conversa aconteceu"')
    expect(JSON.stringify(conversation?.message.blocks)).toContain('"text":"Ainda não"')
    expect(direct.slice(4).map((item) => item.message.text)).toEqual([
      expect.stringContaining(
        'Com você: Documentos do desligamento.\nCarta de aviso, exame demissional e termo de rescisão\nPrazo: 4/3.',
      ),
      expect.stringContaining('Com você: Devolução de equipamentos.\nPrazo: 5/3.'),
    ])
    const conversationRef = `flowstep:${id}:conversation:1:${people.manager}`
    const asked = await steps.choose(manager, conversationRef, 'complete')
    expect(asked).toMatchObject({ status: 'asked' })
    expect(JSON.stringify(asked.replace?.blocks)).toContain('A conversa aconteceu')
    expect((await flows.engine.stepsOf(id)).find((step) => step.key === 'conversation')?.status).toBe(
      'waiting',
    )
    const confirmed = await steps.choose(manager, conversationRef, 'confirm')
    expect(confirmed).toMatchObject({
      status: 'closed',
      replace: {
        text: expect.stringContaining(
          'O e-mail da Árvore é suspenso às 18:00 de 5/3, e o Slack fica aberto até as 19:00.',
        ),
      },
    })
    expect(confirmed.replace?.text).toContain('Alguém precisa receber os e-mails que chegarem para Bruno?')
    expect(JSON.stringify(confirmed.replace?.blocks)).toContain(
      `https://people.example.com/offboardings/${id}`,
    )
    expect(await steps.choose(luana, conversationRef, 'after_mine')).toMatchObject({ status: 'asked' })
    expect(await steps.choose(manager, conversationRef, 'after_other')).toEqual({
      status: 'closed',
      messages: [],
    })
    expect(await steps.choose(manager, conversationRef, 'after_mine')).toMatchObject({
      status: 'closed',
      replace: { text: expect.stringContaining('você recebe os e-mails de Bruno') },
    })
    expect(await offboarding.mail.of(id)).toMatchObject({ to: people.manager, state: 'asked' })
    expect((await flows.engine.stepsOf(id)).find((step) => step.key === 'conversation')?.status).toBe('done')
    expect(await steps.update(conversationRef, 'asked')).toMatchObject({ status: 'closed' })

    direct.length = 0
    await flowSlack.dispatch()
    const email = direct.find((item) => item.message.text.includes('E-mail da rescisão'))
    expect(email?.userId).toBe('U-luana@example.com')
    const emailBlocks = JSON.stringify(email?.message.blocks)
    expect(emailBlocks).toContain(`https://people.example.com/offboardings/${id}/emails/severance_email`)
    expect(emailBlocks).toContain('Ler o e-mail')
    expect(emailBlocks).not.toContain('Aprovar')
  })

  it('keeps the accounts of who works the notice until the end of the last day', async () => {
    clock = new Date('2027-02-03T12:00:00Z')
    cuts.length = 0
    const leaving = '00000000-0000-4000-8000-0000000000d1'
    const systems = () => cuts.filter((cut) => cut.personId === leaving).map((cut) => cut.systemId)
    const id = await confirmedExit(leaving, 'Nina', 'worked', '2027-03-05')
    await offboarding.cutoff?.tick()
    expect(cuts).toHaveLength(0)
    expect(await hold(leaving, 'google')).toBe(true)
    clock = new Date('2027-03-05T21:00:00Z')
    await offboarding.cutoff?.tick()
    expect(systems()).toEqual(['google'])
    clock = new Date('2027-03-05T22:00:00Z')
    await offboarding.cutoff?.tick()
    expect(systems()).toEqual(['google', 'slack'])
    await flows.engine.cancel(viewer(people.peopleTeam, 'people_team'), id, 'Teste do aviso trabalhado')
  })

  it('tells the people team once when an account stays open, tries again and lets them finish by hand', async () => {
    clock = new Date('2027-02-04T12:00:00Z')
    cuts.length = 0
    settled.length = 0
    peopleNotices.length = 0
    const leaving = '00000000-0000-4000-8000-0000000000d2'
    cutAnswer = (systemId) =>
      systemId === 'google'
        ? { outcome: 'failed', reason: 'Não deu para falar com o Google.' }
        : { outcome: 'by_hand', reason: null }
    const id = await confirmedExit(leaving, 'Otto', 'paid', '2027-02-11')
    await offboarding.cutoff?.tick()
    await offboarding.cutoff?.tick()
    expect(cuts).toHaveLength(1)
    expect(peopleNotices).toHaveLength(1)
    expect(peopleNotices[0]).toMatchObject({ personId: people.peopleTeam })
    expect(peopleNotices[0]?.text).toContain('O e-mail de Otto ainda está aberto')
    expect(peopleNotices[0]?.text).toContain('tenta de novo às 09:05')
    expect(peopleNotices[0]?.text).toContain(`https://people.example.com/offboardings/${id}`)
    clock = new Date('2027-02-04T12:05:00Z')
    await offboarding.cutoff?.tick()
    expect(cuts).toHaveLength(2)
    expect(peopleNotices).toHaveLength(1)

    const act = (as: string, system: string, verb: string) =>
      call(as, 'POST', `/api/offboarding/${id}/cutoff/${system}/${verb}`)
    expect((await act(people.manager, 'google', 'retry')).status).toBe(403)
    expect((await act(people.manager, 'google', 'done')).status).toBe(403)
    expect((await act(people.peopleTeam, 'github', 'retry')).status).toBe(422)
    expect((await act(people.peopleTeam, 'slack', 'done')).status).toBe(409)
    cutAnswer = (systemId) =>
      systemId === 'google' ? { outcome: 'removed' } : { outcome: 'by_hand', reason: null }
    expect((await act(people.peopleTeam, 'google', 'retry')).status).toBe(200)
    expect(cuts).toHaveLength(3)
    expect((await act(people.peopleTeam, 'google', 'done')).status).toBe(409)

    clock = new Date('2027-02-04T13:00:00Z')
    await offboarding.cutoff?.tick()
    expect(peopleNotices).toHaveLength(2)
    expect(peopleNotices[1]?.text).toContain('Encerre o Slack de Otto')
    await offboarding.cutoff?.tick()
    expect(cuts).toHaveLength(4)
    expect((await act(people.peopleTeam, 'slack', 'done')).status).toBe(200)
    expect(settled).toEqual([{ personId: leaving, systemId: 'slack', closedBy: people.peopleTeam }])
    expect((await stepsOf(id)).conversation?.output).toMatchObject({
      cutoff: {
        lines: [
          { system: 'google', state: 'done', attempts: 3, doneBy: null },
          { system: 'slack', state: 'done', doneBy: people.peopleTeam },
        ],
      },
    })
    cutAnswer = () => ({ outcome: 'removed' })
    await flows.engine.cancel(viewer(people.peopleTeam, 'people_team'), id, 'Teste de conta aberta')
  })

  it('stops the removals when the people team cancels the offboarding within the hour', async () => {
    clock = new Date('2027-02-05T12:00:00Z')
    cuts.length = 0
    const leaving = '00000000-0000-4000-8000-0000000000d3'
    const id = await confirmedExit(leaving, 'Ivo', 'paid', '2027-02-12')
    await offboarding.cutoff?.tick()
    await flows.engine.cancel(viewer(people.peopleTeam, 'people_team'), id, 'A pessoa fica')
    clock = new Date('2027-02-05T14:00:00Z')
    await offboarding.cutoff?.tick()
    expect(cuts.map((cut) => cut.systemId)).toEqual(['google'])
    expect(await hold(leaving, 'slack')).toBe(false)
  })

  it('routes the mail to who the leader names, after the people team confirms', async () => {
    clock = new Date('2027-02-08T12:00:00Z')
    peopleNotices.length = 0
    const leaving = '00000000-0000-4000-8000-0000000000d4'
    const id = await confirmedExit(leaving, 'Davi', 'paid', '2027-02-15')
    const choose = (as: string, to: string | null) => call(as, 'PUT', `/api/offboarding/${id}/mail`, { to })
    const act = (as: string, verb: string) => call(as, 'POST', `/api/offboarding/${id}/mail/${verb}`)
    const routeOf = async () => offboarding.mail.of(id)
    expect((await act(people.peopleTeam, 'confirm')).status).toBe(409)
    expect((await choose(people.manager, leaving)).status).toBe(422)
    expect((await choose(people.peer, people.peer)).status).not.toBe(200)
    expect((await choose(people.manager, null)).status).toBe(200)
    expect(await routeOf()).toMatchObject({ to: null, askedBy: people.manager })
    expect((await choose(people.manager, people.peer)).status).toBe(200)
    expect(await routeOf()).toMatchObject({ to: people.peer, state: 'asked', confirmedBy: null })
    expect((await act(people.manager, 'confirm')).status).toBe(403)
    expect((await act(people.peopleTeam, 'done')).status).toBe(409)
    expect((await act(people.peopleTeam, 'confirm')).status).toBe(200)
    expect(await routeOf()).toMatchObject({ state: 'manual', confirmedBy: people.peopleTeam })
    expect((await choose(people.manager, people.manager)).status).toBe(409)
    peopleNotices.length = 0
    expect((await act(people.manager, 'done')).status).toBe(403)
    expect((await act(people.peopleTeam, 'done')).status).toBe(200)
    expect(await routeOf()).toMatchObject({ state: 'done', doneBy: people.peopleTeam })
    expect(peopleNotices).toEqual([
      { personId: people.peer, text: expect.stringContaining('Os e-mails que chegarem para Davi') },
    ])
    expect((await choose(people.peopleTeam, people.manager)).status).toBe(409)
    expect((await stepsOf(id)).conversation?.output).toMatchObject({
      cutoff: { confirmedBy: people.manager },
    })
    await flows.engine.cancel(viewer(people.peopleTeam, 'people_team'), id, 'Teste do encaminhamento')
  })

  it('tells the people team when the accesses are approved with the mail still to confirm', async () => {
    clock = new Date('2027-02-09T12:00:00Z')
    const leaving = '00000000-0000-4000-8000-0000000000d5'
    const id = await confirmedExit(leaving, 'Gael', 'paid', '2027-02-16')
    peopleNotices.length = 0
    await offboarding.mail.accessApproved(id)
    expect(peopleNotices).toHaveLength(0)
    await offboarding.mail.choose(viewer(people.manager), id, people.manager)
    const before = peopleNotices.length
    await offboarding.mail.accessApproved(id)
    expect(peopleNotices.length).toBe(before + 1)
    expect(peopleNotices.at(-1)).toMatchObject({
      personId: people.peopleTeam,
      text: expect.stringContaining('Confirme quem recebe os e-mails de Gael'),
    })
    await flows.engine.cancel(viewer(people.peopleTeam, 'people_team'), id, 'Teste do aviso')
  })

  it('keeps only the files the leader chose, and nothing is deleted before that', async () => {
    clock = new Date('2027-02-09T13:00:00Z')
    peopleNotices.length = 0
    const leaving = '00000000-0000-4000-8000-0000000000d6'
    const file = (id: string, title: string, users: string[], lastUsedAt = '2027-02-08T10:00:00.000Z') => ({
      id,
      title,
      type: 'document',
      lastUsedAt,
      people: users.map((email) => ({ email, uses: 1 })),
    })
    driveFiles = [
      file('plan', 'Plano do ano', ['pedro@example.com', 'marcos@example.com', 'diana@example.com']),
      file('old', 'Rascunho antigo', ['pedro@example.com'], '2026-09-09T10:00:00.000Z'),
      file('guest', 'Só gente de fora usou', ['someone@elsewhere.com']),
    ]
    gateway.answer('offboarding_files', { keep: [1, 9] })
    const id = await confirmedExit(leaving, 'Hugo', 'paid', '2027-02-17')
    const folder = 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn'
    const get = (as: string) => call(as, 'GET', `/api/offboarding/${id}/files`)
    const put = (as: string, keep: string[], link: string | null) =>
      call(as, 'PUT', `/api/offboarding/${id}/files`, { keep, folder: link })
    expect((await get(people.manager)).status).toBe(409)
    await offboarding.cutoff?.run(id)
    peopleNotices.length = 0
    await offboarding.files?.tick()
    await offboarding.files?.tick()
    expect(peopleNotices.filter((notice) => notice.text.includes('Hugo'))).toEqual([
      { personId: people.manager, text: expect.stringContaining('Outras pessoas usaram 2 arquivos') },
    ])
    expect(await offboarding.openBeforeDeletion(id)).toEqual([
      'dizer quem recebe os e-mails',
      'escolher os arquivos do Drive que ficam',
    ])
    const seen = await get(people.manager)
    expect(seen.body).toMatchObject({
      name: 'Hugo',
      deletesFrom: '2027-03-19',
      suggestedBy: 'ai',
      canChange: true,
      rows: [
        { id: 'plan', people: ['Pedro', 'Marcos'], others: 1, suggested: true, kept: false },
        { id: 'old', people: ['Pedro'], others: 0, suggested: false },
      ],
    })
    expect((await get(people.peer)).status).not.toBe(200)
    expect((await get(people.payroll)).status).not.toBe(200)
    expect((await put(people.manager, ['guest'], folder)).status).toBe(422)
    expect((await put(people.manager, ['plan'], 'https://example.com/folder')).status).toBe(422)
    expect((await put(people.manager, ['plan'], null)).status).toBe(422)
    peopleNotices.length = 0
    expect((await put(people.manager, ['plan'], folder)).status).toBe(200)
    expect(peopleNotices).toEqual([
      { personId: people.peopleTeam, text: expect.stringContaining('Guarde 1 arquivo de Hugo') },
    ])
    const stored = JSON.stringify((await stepsOf(id)).conversation?.output)
    expect(stored).toContain('Plano do ano')
    expect(stored).not.toContain('Rascunho antigo')
    const saved = (as: string) => call(as, 'POST', `/api/offboarding/${id}/files/saved`)
    expect((await saved(people.manager)).status).toBe(403)
    expect((await saved(people.peopleTeam)).status).toBe(200)
    expect((await saved(people.peopleTeam)).status).toBe(409)
    expect((await put(people.manager, [], null)).status).toBe(409)
    expect(await offboarding.openBeforeDeletion(id)).toEqual(['dizer quem recebe os e-mails'])
    await flows.engine.cancel(viewer(people.peopleTeam, 'people_team'), id, 'Teste dos arquivos')
  })

  describe('accesses that stay open after the last day', () => {
    const luana = viewer(people.peopleTeam, 'people_team')
    const refused = (systemId: string): AccessTaskState => ({
      systemId,
      action: 'revoke',
      state: 'error',
      error: `${systemId} recusou.`,
    })
    const aboutAccess = () => peopleNotices.filter((notice) => notice.text.includes('Ainda há acessos'))
    const at = async (time: string) => {
      clock = new Date(time)
      await flows.engine.tick()
    }

    const leftOpen = async (id: string, name: string, tasks: AccessTaskState[]) => {
      clock = new Date('2027-02-10T12:00:00Z')
      for (const as of [people.peopleTeam, people.manager, people.payroll])
        cookies.set(as, `colmeia_session=${(await sessions.create(as)).token}`)
      granted = []
      revokeTasks = []
      techBotSystems = []
      approvalStands = true
      retryAnswer = () => ({ done: [], failed: revokeTasks.map((task) => task.systemId), byHand: [] })
      cutAnswer = () => ({ outcome: 'removed' })
      const requestId = await confirmedExit(id, name, 'paid', '2027-02-17')
      await at('2027-02-10T13:00:00Z')
      await offboarding.cutoff?.tick()
      revokeTasks = tasks
      peopleNotices.length = 0
      retries.length = 0
      await at('2027-02-17T21:30:00Z')
      return requestId
    }

    it('tells the people team once per exit, with every system, and tries again each hour', async () => {
      const leaving = '00000000-0000-4000-8000-0000000000f1'
      const id = await leftOpen(leaving, 'Zilda', [refused('google'), refused('github')])
      expect(aboutAccess()).toHaveLength(1)
      expect(aboutAccess()[0]).toMatchObject({ personId: people.peopleTeam })
      const text = aboutAccess()[0]?.text ?? ''
      expect(text).toContain('Ainda há acessos abertos de Zilda')
      expect(text).toContain('• google: google recusou.\n• github: github recusou.')
      expect(text).toContain('Remova a conta à mão')
      expect(text).toContain('tenta de novo às 19:30')
      expect(text).toContain(`https://people.example.com/offboardings/${id}`)
      expect(retries).toEqual([])
      expect((await stepsOf(id)).end?.note).toContain('Falta revogar: google (google recusou.)')

      await flows.engine.wake(id, 'end')
      expect(retries).toEqual([])
      await at('2027-02-17T22:30:00Z')
      expect(retries).toEqual([{ personId: leaving, skip: ['slack'] }])
      retryAnswer = () => {
        revokeTasks = []
        return { done: ['google', 'github'], failed: [], byHand: [] }
      }
      await at('2027-02-17T23:30:00Z')
      expect(retries).toHaveLength(2)
      expect(aboutAccess()).toHaveLength(1)
      expect((await stepsOf(id)).end?.note).not.toContain('Falta revogar')
      await at('2027-02-18T00:30:00Z')
      expect(retries).toHaveLength(2)
      await flows.engine.cancel(luana, id, 'Teste de acesso aberto')
    })

    it('stops when the offboarding is cancelled', async () => {
      const id = await leftOpen('00000000-0000-4000-8000-0000000000f2', 'Zulmira', [refused('google')])
      await flows.engine.cancel(luana, id, 'A pessoa fica')
      await at('2027-02-17T22:30:00Z')
      await at('2027-02-17T23:30:00Z')
      expect(retries).toEqual([])
      expect(aboutAccess()).toHaveLength(1)
    })

    it('stops while the last day is moved to the future', async () => {
      const id = await leftOpen('00000000-0000-4000-8000-0000000000f3', 'Zoraide', [refused('google')])
      const asked = await call(people.payroll, 'POST', `/api/flows/requests/${id}/steps/severance/reject`, {
        reason: 'O último dia mudou.',
      })
      expect(asked.status).toBe(200)
      const moved = await call(people.peopleTeam, 'PUT', `/api/offboarding/${id}/exit`, {
        lastDay: '2027-02-26',
      })
      expect(moved.status).toBe(200)
      await at('2027-02-17T22:30:00Z')
      await at('2027-02-19T12:00:00Z')
      expect(retries).toEqual([])
      await at('2027-02-26T21:30:00Z')
      expect(retries).toHaveLength(1)
      expect(aboutAccess()).toHaveLength(1)
      await flows.engine.cancel(luana, id, 'Teste da data')
    })

    it('stops when someone finishes it by hand', async () => {
      const id = await leftOpen('00000000-0000-4000-8000-0000000000f4', 'Zuleica', [refused('google')])
      revokeTasks = []
      await at('2027-02-17T22:30:00Z')
      expect(retries).toEqual([])
      expect(aboutAccess()).toHaveLength(1)
      await flows.engine.cancel(luana, id, 'Teste de feito à mão')
    })

    it('does not try without a standing approval, and asks for a new one', async () => {
      const id = await leftOpen('00000000-0000-4000-8000-0000000000f5', 'Zenilda', [refused('google')])
      approvalStands = false
      await at('2027-02-17T22:30:00Z')
      expect(retries).toEqual([])
      expect((await stepsOf(id)).end?.note).toContain('A aprovação das revogações não vale mais')
      await flows.engine.cancel(luana, id, 'Teste do ok')
    })

    it('leaves alone what needs a person', async () => {
      const id = await leftOpen('00000000-0000-4000-8000-0000000000f6', 'Zacarias', [refused('google')])
      retryAnswer = () => ({ done: [], failed: [], byHand: ['google'] })
      await at('2027-02-17T22:30:00Z')
      expect((await stepsOf(id)).end?.note).toContain('não tenta de novo sozinha')
      await at('2027-02-17T23:30:00Z')
      expect(retries.at(-1)?.skip).toContain('google')
      expect(aboutAccess()).toHaveLength(1)
      await flows.engine.cancel(luana, id, 'Teste à mão')
    })
  })

  it('marks by use when the model fails, and waits when Google does not answer', async () => {
    clock = new Date('2027-02-09T14:00:00Z')
    const leaving = '00000000-0000-4000-8000-0000000000d7'
    const id = await confirmedExit(leaving, 'Iara', 'paid', '2027-02-18')
    await offboarding.cutoff?.run(id)
    driveFiles = new Error('google drive activity failed with status 403')
    await offboarding.files?.tick()
    expect(await offboarding.files?.of(id)).toBeNull()
    driveFiles = [
      {
        id: 'goals',
        title: 'Metas',
        type: 'spreadsheet',
        lastUsedAt: '2027-02-08T10:00:00.000Z',
        people: [
          { email: 'pedro@example.com', uses: 3 },
          { email: 'marcos@example.com', uses: 1 },
        ],
      },
    ]
    await offboarding.files?.tick()
    expect(await offboarding.files?.of(id)).toBeNull()
    clock = new Date('2027-02-09T14:31:00Z')
    gateway.answer('offboarding_files', () => {
      throw new Error('model off')
    })
    await offboarding.files?.tick()
    expect(await offboarding.files?.of(id)).toMatchObject({ suggested: ['goals'], suggestedBy: 'usage' })
    clock = new Date('2027-02-09T14:45:00Z')
    driveFiles = new Error('google drive activity failed with status 500')
    expect((await call(people.manager, 'GET', `/api/offboarding/${id}/files`)).status).toBe(503)
    expect(
      (await call(people.manager, 'PUT', `/api/offboarding/${id}/files`, { keep: [], folder: null })).status,
    ).toBe(200)
    expect(await offboarding.openBeforeDeletion(id)).toEqual(['dizer quem recebe os e-mails'])
    driveFiles = []
    await flows.engine.cancel(viewer(people.peopleTeam, 'people_team'), id, 'Teste dos arquivos')
  })

  const serviceOf = (only: string) => {
    const asks: ExitAsk[] = []
    const acts: string[] = []
    const state = {
      answer: { status: 'waiting_ok', approvedAt: null } as ExitAnswer,
      fail: null as ExecutorFailure | null,
      closed: null as ExecutorFailure | null,
      google: (() => ({ outcome: 'removed' })) as () => AccountCut,
      suspensions: 0,
      asks,
      acts,
    }
    let held: RevocationHold = async () => false
    const act = (key: string) => async () => {
      acts.push(key)
      if (state.fail) throw state.fail
      return { outcome: 'done' as const, detail: null }
    }
    const exits: ExitPowers = {
      open: async (ask) => {
        if (ask.requestId !== only) throw new ExecutorFailure('service_error', 'Outro desligamento.')
        asks.push(ask)
        if (state.closed) throw state.closed
        return state.answer
      },
      files: async () => {
        acts.push('files')
        if (state.fail) throw state.fail
        return []
      },
      closeSlack: act('slack'),
      routeMail: act('mail'),
      cancel: async () => {
        acts.push('cancel')
        if (state.fail) throw state.fail
      },
    }
    const notices: { personId: string; text: string }[] = []
    const shared = {
      engine: flows.engine,
      core,
      now: () => clock,
      peopleTeam: async () => [people.peopleTeam],
      notify: async (personId: string, text: string) => void notices.push({ personId, text }),
      linkTo: (requestId: string) => `https://people.example.com/offboardings/${requestId}`,
    }
    const mail = new MailRoutes({ ...shared, confirmedElsewhere: true })
    const desk = new ExitDesk({ ...shared, exits, mail, timeZone: 'America/Sao_Paulo' })
    const closed: Cut[] = []
    const runner = new CutoffRunner({
      ...shared,
      timeZone: 'America/Sao_Paulo',
      exits: desk,
      access: {
        cutAccount: async () => {
          state.suspensions += 1
          return state.google()
        },
        settleCut: async (personId, systemId, closedBy) => void closed.push({ personId, systemId, closedBy }),
        holdRevocations: (next) => {
          held = next
        },
      },
    })
    const files = new LeaverFilesDesk({ ...shared, usage: desk.usage(), gateway, actions })
    const outputOf = async (id: string) =>
      (await stepsOf(id)).conversation?.output as {
        approval: { status: string } | null
        mail: { state: string; reason: string | null } | null
        cutoff: { lines: { system: string; state: string; reason: string | null }[] }
      }
    const slackOf = async (id: string) => (await outputOf(id)).cutoff.lines[1]
    const googleOf = async (id: string) => (await outputOf(id)).cutoff.lines[0]
    const isHeld = (personId: string) => held(personId, 'google')
    return { state, notices, mail, desk, runner, files, closed, outputOf, slackOf, googleOf, isHeld }
  }
  const notApproved =
    (reason = 'Falta o ok.') =>
    () =>
      ({ outcome: 'failed', reason, code: 'not_approved' }) as const
  const confirmPage = 'https://exits.example.com/exits/1'
  const openExit = async (personId: string, name: string): Promise<string> => {
    at('2027-02-09T15:00:00Z')
    const id = await confirmedExit(personId, name, 'paid', '2027-02-09')
    await offboarding.cutoff?.run(id)
    const key = (await stepsOf(id)).conversation?.key as string
    await flows.engine.patchStep(id, key, (step) => {
      const output = conversationOutputSchema.parse(step.output)
      const lines = output.cutoff?.lines.map((line) =>
        line.system === 'google'
          ? cutLineSchema.parse({ system: 'google', at: line.at, state: 'pending' })
          : line,
      )
      return { output: { ...output, cutoff: { ...output.cutoff, lines } } }
    })
    return id
  }
  const luana = viewer(people.peopleTeam, 'people_team')
  const at = (time: string) => {
    clock = new Date(time)
  }

  it('acts through the exit service only after the approval, with who gets the mail in the same ask', async () => {
    at('2027-02-09T15:00:00Z')
    const leaving = '00000000-0000-4000-8000-0000000000e1'
    const id = await confirmedExit(leaving, 'Kaio', 'paid', '2027-02-17')
    const exit = serviceOf(id)
    await exit.runner.run(id)
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(0)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    await exit.desk.tick()
    expect(exit.state.asks).toEqual([
      {
        requestId: id,
        email: 'kaio@example.com',
        name: 'Kaio',
        lastDay: '2027-02-17',
        mailTo: 'pedro@example.com',
        suspendNow: true,
      },
    ])
    expect(exit.notices).toHaveLength(0)
    at('2027-02-09T16:00:00Z')
    await exit.runner.tick()
    await exit.files.tick()
    expect(exit.state.acts).toEqual([])
    expect(await exit.slackOf(id)).toMatchObject({ state: 'pending' })
    exit.state.answer = { status: 'approved', approvedAt: '2027-02-09T16:01:00.000Z' }
    at('2027-02-09T16:02:00Z')
    await exit.desk.tick()
    await exit.runner.tick()
    await exit.files.tick()
    expect(exit.state.acts).toEqual(['mail', 'slack', 'files'])
    expect(exit.closed).toEqual([{ personId: leaving, systemId: 'slack', closedBy: people.manager }])
    expect(await exit.slackOf(id)).toMatchObject({ state: 'done' })
    expect((await exit.outputOf(id)).mail).toMatchObject({ state: 'done' })
    expect(exit.notices.map((notice) => notice.personId)).toEqual([people.peer, people.manager])
    await exit.desk.tick()
    await exit.runner.tick()
    expect(exit.state.acts).toEqual(['mail', 'slack', 'files'])
    await exit.desk.cancelled(id)
    expect(exit.state.acts.at(-1)).toBe('cancel')
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  const changeNotice = async (id: string, kind: 'worked' | 'paid' | 'none', immediate = false) => {
    const exitStep = (await stepsOf(id)).exit
    const talk = (await stepsOf(id)).conversation
    await flows.engine.patchStep(id, exitStep?.key as string, (step) => ({
      output: { ...(step.output as object), notice: { kind, days: 30 }, immediate },
    }))
    await flows.engine.patchStep(id, talk?.key as string, (step) => {
      const output = conversationOutputSchema.parse(step.output)
      const lastHour = '2027-02-17T21:00:00.000Z'
      const waits = kind !== 'paid' && !immediate
      const lines = output.cutoff?.lines.map((line) =>
        line.state === 'done' ? line : { ...line, at: waits ? lastHour : (output.cutoff?.confirmedAt ?? '') },
      )
      return { output: { ...output, cutoff: { ...output.cutoff, lines } } }
    })
  }

  it('asks to suspend before the last day only for a notice the people team approved as not worked', async () => {
    at('2027-02-09T15:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000f4', 'Zuleica', 'worked', '2027-02-17')
    const exit = serviceOf(id)
    for (const [kind, immediate, suspendNow] of [
      ['worked', false, false],
      ['none', false, false],
      ['paid', false, true],
      ['worked', true, true],
    ] as const) {
      await changeNotice(id, kind, immediate)
      await exit.desk.sync(id, { due: true })
      expect(exit.state.asks.at(-1)).toMatchObject({ suspendNow, lastDay: '2027-02-17' })
    }
    const exitKey = (await stepsOf(id)).exit?.key as string
    await flows.engine.patchStep(id, exitKey, (step) => ({
      output: { ...(step.output as object), approvedBy: null },
    }))
    await exit.desk.sync(id, { due: true })
    expect(exit.state.asks.at(-1)).toMatchObject({ suspendNow: false, lastDay: '2027-02-17' })
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('asks for a new approval when the exit changes between now and the last day', async () => {
    const id = await openExit('00000000-0000-4000-8000-0000000000f5', 'Olavo')
    const exit = serviceOf(id)
    await changeNotice(id, 'worked')
    exit.state.answer = { status: 'approved', approvedAt: '2027-02-09T15:00:00.000Z' }
    await exit.desk.sync(id, { due: true })
    expect((await exit.outputOf(id)).approval).toMatchObject({ status: 'approved', suspendNow: false })
    exit.state.answer = { status: 'waiting_ok', approvedAt: null }
    await changeNotice(id, 'paid')
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(2)
    expect(exit.state.asks.at(-1)).toMatchObject({ suspendNow: true })
    expect((await exit.outputOf(id)).approval).toMatchObject({ status: 'waiting_ok', suspendNow: true })
    exit.state.answer = { status: 'approved', approvedAt: '2027-02-09T15:05:00.000Z' }
    at('2027-02-09T15:06:00Z')
    await exit.desk.tick()
    expect((await exit.outputOf(id)).approval).toMatchObject({ status: 'approved', suspendNow: true })
    expect(exit.state.acts).not.toContain('cancel')
    await changeNotice(id, 'worked')
    const asked = exit.state.asks.length
    await exit.desk.tick()
    expect(exit.state.acts.at(-1)).toBe('cancel')
    expect(exit.state.asks).toHaveLength(asked)
    expect((await exit.outputOf(id)).approval).toBeNull()
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('asks after ten minutes without an answer about the mail, and again when who receives it changes', async () => {
    at('2027-02-09T17:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000e2', 'Lia', 'paid', '2027-02-18')
    const exit = serviceOf(id)
    exit.state.answer = { status: 'approved', approvedAt: null }
    await exit.runner.run(id)
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(0)
    at('2027-02-09T17:10:00Z')
    await exit.desk.tick()
    expect(exit.state.asks.at(-1)).toMatchObject({ mailTo: null })
    exit.state.answer = { status: 'waiting_ok', approvedAt: null }
    await exit.mail.choose(luana, id, people.manager)
    await exit.desk.tick()
    expect(exit.state.asks.at(-1)).toMatchObject({ mailTo: 'marcos@example.com' })
    expect((await exit.outputOf(id)).approval).toMatchObject({ status: 'waiting_ok', mailTo: people.manager })
    expect((await exit.outputOf(id)).mail).toMatchObject({ state: 'asked' })
    expect(exit.state.acts).toEqual([])
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('asks again by itself when the approval expires, once a day, and then leaves it by hand', async () => {
    at('2027-02-09T15:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000e7', 'Bento', 'paid', '2027-02-17')
    const exit = serviceOf(id)
    await exit.runner.run(id)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    await exit.desk.tick()
    exit.state.answer = { status: 'expired', approvedAt: null }
    at('2027-02-10T14:00:00Z')
    await exit.desk.tick()
    await exit.runner.tick()
    expect(exit.state.asks.filter((ask) => ask.again)).toHaveLength(0)
    expect(await exit.slackOf(id)).toMatchObject({ state: 'pending' })
    for (const day of ['10', '11', '12', '13']) {
      at(`2027-02-${day}T16:00:00Z`)
      await exit.desk.tick()
      await exit.desk.tick()
    }
    expect(exit.state.asks.filter((ask) => ask.again)).toHaveLength(2)
    expect(exit.notices.map((notice) => notice.text)).toEqual([
      expect.stringContaining('Falta encerrar o Slack, passar os e-mails e ler os arquivos do Drive.'),
      expect.stringContaining('A Colmeia pediu de novo no canal do time.'),
      expect.stringContaining('A Colmeia parou de pedir o ok da saída de Bento'),
    ])
    await exit.runner.tick()
    expect(await exit.slackOf(id)).toMatchObject({ state: 'manual' })
    expect(exit.state.acts).toEqual([])
    exit.state.answer = { status: 'waiting_ok', approvedAt: null }
    await exit.desk.renew(luana, id)
    expect((await exit.outputOf(id)).approval).toMatchObject({ renewals: 0, stoppedAt: null })
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('reads the files after the approval expires, and asks for a new one only for what is missing', async () => {
    at('2027-02-09T15:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000e8', 'Rute', 'paid', '2027-02-17')
    const exit = serviceOf(id)
    exit.state.answer = { status: 'approved', approvedAt: '2027-02-09T15:20:00.000Z' }
    await exit.runner.run(id)
    at('2027-02-09T16:00:00Z')
    await exit.desk.tick()
    await exit.runner.tick()
    expect(exit.state.acts).toEqual(['slack'])
    at('2027-02-10T16:00:00Z')
    exit.state.answer = { status: 'expired', approvedAt: null }
    await exit.mail.choose(viewer(people.manager), id, null)
    await exit.desk.tick()
    expect((await exit.outputOf(id)).approval).toMatchObject({ status: 'approved' })
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    await exit.desk.tick()
    expect(exit.state.asks.at(-1)).toMatchObject({ mailTo: 'pedro@example.com' })
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('keeps the list of files for some hours and reads it even after the approval expires', async () => {
    at('2027-02-09T15:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000e9', 'Caetano', 'paid', '2027-02-17')
    const exit = serviceOf(id)
    exit.state.answer = { status: 'approved', approvedAt: '2027-02-09T15:20:00.000Z' }
    await exit.runner.run(id)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    exit.state.fail = new ExecutorFailure('failed', 'Tente depois.')
    await exit.desk.tick()
    exit.state.answer = { status: 'expired', approvedAt: null }
    at('2027-02-10T15:30:00Z')
    exit.state.fail = new ExecutorFailure('too_many', 'Muitas leituras.')
    await exit.desk.sync(id)
    expect((await exit.outputOf(id)).approval).toMatchObject({
      status: 'expired',
      approvedAt: '2027-02-09T15:20:00.000Z',
    })
    exit.state.fail = null
    const usage = exit.desk.usage()
    const leaver = { requestId: id, email: 'caetano@example.com' }
    expect(await usage.read(leaver)).toEqual([])
    at('2027-02-10T18:00:00Z')
    expect(await usage.read(leaver)).toEqual([])
    expect(exit.state.acts.filter((act) => act === 'files')).toHaveLength(1)
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('forgets the list of files when the choice ends', async () => {
    at('2027-02-09T15:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000ec', 'Evandro', 'paid', '2027-02-17')
    const exit = serviceOf(id)
    exit.state.answer = { status: 'approved', approvedAt: '2027-02-09T15:00:00.000Z' }
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    await exit.desk.tick()
    const usage = exit.desk.usage()
    const leaver = { requestId: id, email: 'evandro@example.com' }
    const readings = () => exit.state.acts.filter((act) => act === 'files').length
    await usage.read(leaver)
    await exit.desk.tick()
    await usage.read(leaver)
    expect(readings()).toBe(1)
    const key = (await stepsOf(id)).conversation?.key as string
    await flows.engine.patchStep(id, key, (step) => ({
      output: {
        ...(step.output as object),
        files: {
          readAt: '2027-02-09T15:00:00.000Z',
          count: 0,
          suggested: [],
          suggestedBy: 'usage',
          chosenAt: '2027-02-09T15:00:00.000Z',
        },
      },
    }))
    await exit.desk.tick()
    await usage.read(leaver)
    expect(readings()).toBe(2)
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('does not ask again for a changed last day when nothing is missing', async () => {
    at('2027-02-09T15:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000eb', 'Leandro', 'paid', '2027-02-17')
    const exit = serviceOf(id)
    exit.state.answer = { status: 'approved', approvedAt: '2027-02-09T15:20:00.000Z' }
    await exit.runner.run(id)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    await exit.desk.tick()
    at('2027-02-09T17:00:00Z')
    await exit.runner.run(id, 'slack')
    expect(exit.state.acts).toEqual(expect.arrayContaining(['mail', 'slack']))
    const asked = exit.state.asks.length
    const key = (await stepsOf(id)).conversation?.key as string
    await flows.engine.patchStep(id, key, (step) => ({
      output: { ...(step.output as object), lastDay: '2027-02-19' },
    }))
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(asked)
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('waits for the day of the first cut, and asks again when the last day changes', async () => {
    at('2027-02-09T15:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000ea', 'Wagner', 'worked', '2027-03-11')
    const exit = serviceOf(id)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    await exit.desk.tick()
    at('2027-03-10T23:00:00Z')
    await exit.desk.tick()
    at('2027-03-11T10:59:00Z')
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(0)
    at('2027-03-11T11:00:00Z')
    exit.state.answer = { status: 'approved', approvedAt: null }
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(1)
    await flows.engine.tick()
    const asked = await call(people.payroll, 'POST', `/api/flows/requests/${id}/steps/severance/reject`, {
      reason: 'O último dia mudou.',
    })
    expect(asked.status).toBe(200)
    const moved = await call(people.peopleTeam, 'PUT', `/api/offboarding/${id}/exit`, {
      lastDay: '2027-03-15',
    })
    expect(moved.status).toBe(200)
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(1)
    expect((await exit.outputOf(id)).approval).toBeNull()
    at('2027-03-11T23:00:00Z')
    await exit.runner.run(id)
    expect((await exit.outputOf(id)).cutoff.lines).toMatchObject([
      { system: 'google', state: 'pending', at: '2027-03-15T21:00:00.000Z' },
      { system: 'slack', state: 'pending', at: '2027-03-15T22:00:00.000Z' },
    ])
    at('2027-03-15T10:59:00Z')
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(1)
    at('2027-03-15T11:00:00Z')
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(2)
    expect(exit.state.asks.at(-1)).toMatchObject({ lastDay: '2027-03-15' })
    expect(exit.state.asks.at(-1)?.again).toBeUndefined()
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('goes back to the work by hand when the approval is refused, until the people team asks again', async () => {
    at('2027-02-09T18:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000e3', 'Milo', 'paid', '2027-02-19')
    const exit = serviceOf(id)
    await exit.runner.run(id)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    exit.state.answer = { status: 'refused', approvedAt: null }
    await exit.desk.tick()
    expect(exit.notices).toEqual([
      {
        personId: people.peopleTeam,
        text: expect.stringContaining('Confirme quem recebe os e-mails de Milo'),
      },
    ])
    at('2027-02-09T19:00:00Z')
    await exit.runner.tick()
    expect(await exit.slackOf(id)).toMatchObject({
      state: 'manual',
      reason: expect.stringContaining('não deu o ok'),
    })
    expect(exit.state.acts).toEqual([])
    expect(exit.state.asks).toHaveLength(1)
    const key = (await stepsOf(id)).conversation?.key as string
    await flows.engine.patchStep(id, key, (step) => ({
      output: { ...(step.output as object), lastDay: '2027-02-22' },
    }))
    await exit.desk.tick()
    expect(exit.state.asks).toHaveLength(1)
    expect((await exit.outputOf(id)).approval).toMatchObject({ status: 'refused' })
    await expect(exit.desk.renew(viewer(people.manager), id)).rejects.toMatchObject({ code: 'forbidden' })
    exit.state.answer = { status: 'approved', approvedAt: null }
    await exit.desk.renew(luana, id)
    expect(exit.state.asks.at(-1)).toMatchObject({ again: true, lastDay: '2027-02-22' })
    await expect(exit.desk.renew(luana, id)).rejects.toMatchObject({ code: 'invalid_state' })
    await exit.runner.run(id, 'slack')
    expect(await exit.slackOf(id)).toMatchObject({ state: 'done' })
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('tries the mail again and leaves it by hand after five failures, and waits when the approval is gone', async () => {
    at('2027-02-09T20:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000e4', 'Noa', 'paid', '2027-02-20')
    const exit = serviceOf(id)
    await exit.runner.run(id)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    exit.state.answer = { status: 'approved', approvedAt: null }
    exit.state.fail = new ExecutorFailure('failed', 'O Google não aceitou o endereço.')
    for (let minute = 0; minute < 30; minute += 1) {
      at(`2027-02-09T20:${String(minute).padStart(2, '0')}:00Z`)
      await exit.desk.tick()
    }
    expect(exit.state.acts).toEqual(['mail', 'mail', 'mail', 'mail', 'mail'])
    expect((await exit.outputOf(id)).mail).toMatchObject({
      state: 'manual',
      reason: 'O Google não aceitou o endereço.',
    })
    expect(exit.notices.map((notice) => notice.text)).toEqual([
      expect.stringContaining('Passe os e-mails de Noa para Pedro'),
    ])
    at('2027-02-09T21:00:00Z')
    exit.state.answer = { status: 'waiting_ok', approvedAt: null }
    exit.state.fail = new ExecutorFailure('not_approved', 'Falta o ok.')
    await exit.runner.tick()
    expect(await exit.slackOf(id)).toMatchObject({ state: 'pending' })
    expect((await exit.outputOf(id)).approval).toMatchObject({ status: 'waiting_ok' })
    await exit.desk.cancelled(id)
    exit.state.fail = null
    await exit.desk.tick()
    expect(exit.state.acts.filter((act) => act === 'cancel')).toHaveLength(2)
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('leaves the Slack and the mail by hand at once when the service never acts on the person', async () => {
    at('2027-02-09T22:00:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000e5', 'Zeca', 'paid', '2027-02-21')
    const exit = serviceOf(id)
    await exit.runner.run(id)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    exit.state.closed = new ExecutorFailure('protected', 'Esta conta é protegida.')
    await exit.desk.tick()
    await exit.desk.tick()
    const byHand = { state: 'manual', reason: 'Esta conta é protegida.' }
    expect((await exit.outputOf(id)).mail).toMatchObject(byHand)
    expect(exit.notices).toEqual([
      { personId: people.peopleTeam, text: expect.stringContaining('Passe os e-mails de Zeca para Pedro') },
    ])
    at('2027-02-09T23:00:00Z')
    await exit.runner.tick()
    expect(await exit.slackOf(id)).toMatchObject(byHand)
    expect(exit.state.acts).toEqual([])
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('waits for the confirmation to suspend the e-mail, tells who confirms and says once that it is late', async () => {
    const leaving = '00000000-0000-4000-8000-0000000000f1'
    const id = await openExit(leaving, 'Jurema')
    const exit = serviceOf(id)
    exit.state.google = notApproved()
    exit.state.answer = { status: 'waiting_ok', approvedAt: null, link: confirmPage }
    await exit.runner.run(id)
    expect(exit.state.asks).toHaveLength(0)
    expect(exit.notices).toEqual([])
    expect(await exit.googleOf(id)).toMatchObject({ state: 'pending', reason: null })
    expect(await exit.isHeld(leaving)).toBe(true)
    at('2027-02-09T15:10:00Z')
    await exit.runner.tick()
    await exit.runner.tick()
    expect(exit.state.asks).toHaveLength(1)
    expect(exit.notices).toEqual([
      {
        personId: people.peopleTeam,
        text: expect.stringContaining('*A suspensão do e-mail de Jurema espera uma confirmação*'),
      },
    ])
    expect(exit.notices[0]?.text).toContain(`<${confirmPage}|Abrir a página para confirmar>`)
    expect(conversationOutputSchema.parse((await stepsOf(id)).conversation?.output).approval).toMatchObject({
      status: 'waiting_ok',
      link: confirmPage,
    })
    at('2027-02-09T15:41:00Z')
    await exit.runner.tick()
    await exit.runner.tick()
    at('2027-02-09T17:00:00Z')
    await exit.runner.tick()
    expect(exit.notices).toHaveLength(2)
    expect(exit.notices[1]?.text).toContain('*A suspensão do e-mail de Jurema está atrasada*')
    expect(exit.state.suspensions).toBe(1)
    expect(await exit.googleOf(id)).toMatchObject({ state: 'pending', reason: null })
    exit.state.google = () => ({ outcome: 'removed' })
    exit.state.answer = { status: 'approved', approvedAt: '2027-02-09T17:01:00.000Z' }
    at('2027-02-09T17:02:00Z')
    await exit.runner.tick()
    expect(await exit.googleOf(id)).toMatchObject({ state: 'done' })
    expect(await exit.isHeld(leaving)).toBe(false)
    expect(exit.notices).toHaveLength(2)
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('still tells a failure when the service or Google fails, even while it waits', async () => {
    const id = await openExit('00000000-0000-4000-8000-0000000000f2', 'Teodoro')
    const exit = serviceOf(id)
    exit.state.google = notApproved()
    await exit.mail.choose(viewer(people.manager), id, null)
    await exit.runner.run(id)
    expect(exit.notices.map((notice) => notice.text)).toEqual([
      expect.stringContaining('espera uma confirmação'),
    ])
    expect(exit.notices[0]?.text).toContain('O pedido está no canal do time.')
    exit.state.closed = new ExecutorFailure(
      'service_unreachable',
      'Não deu para falar com o serviço de acessos.',
    )
    at('2027-02-09T15:01:00Z')
    await exit.runner.tick()
    expect(await exit.googleOf(id)).toMatchObject({ state: 'failed' })
    expect(exit.notices[1]?.text).toContain('*O e-mail de Teodoro ainda está aberto*')
    expect(exit.notices[1]?.text).toContain('Não deu para falar com o serviço de acessos.')
    exit.state.closed = null
    at('2027-02-09T15:06:00Z')
    await exit.runner.tick()
    expect(await exit.googleOf(id)).toMatchObject({ state: 'pending', reason: null })
    expect(exit.notices).toHaveLength(2)
    exit.state.answer = { status: 'approved', approvedAt: null }
    exit.state.google = notApproved('O último dia desta pessoa ainda não chegou.')
    at('2027-02-09T15:08:00Z')
    await exit.runner.tick()
    expect(await exit.googleOf(id)).toMatchObject({
      state: 'failed',
      reason: 'O último dia desta pessoa ainda não chegou.',
    })
    exit.state.google = () => ({ outcome: 'failed', reason: 'O Google recusou.', code: 'failed' })
    at('2027-02-09T15:14:00Z')
    await exit.runner.tick()
    expect(await exit.googleOf(id)).toMatchObject({ state: 'failed', reason: 'O Google recusou.' })
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('tells once that the confirmation was refused, and suspends after the ok asked again', async () => {
    const id = await openExit('00000000-0000-4000-8000-0000000000f3', 'Olga')
    const exit = serviceOf(id)
    exit.state.google = notApproved()
    exit.state.answer = { status: 'refused', approvedAt: null }
    await exit.mail.choose(viewer(people.manager), id, null)
    await exit.runner.run(id)
    await exit.runner.tick()
    await exit.runner.tick()
    expect(exit.state.suspensions).toBe(1)
    expect(exit.state.asks).toHaveLength(1)
    expect(await exit.googleOf(id)).toMatchObject({ state: 'failed', attempts: 1 })
    expect(exit.notices).toHaveLength(1)
    expect(exit.notices[0]?.text).toContain('O time de Gente recusou o pedido de confirmação.')
    exit.state.answer = { status: 'waiting_ok', approvedAt: null, link: confirmPage }
    await exit.desk.renew(luana, id)
    await exit.runner.tick()
    expect(exit.notices).toHaveLength(2)
    expect(exit.notices[1]?.text).toContain('espera uma confirmação')
    exit.state.google = () => ({ outcome: 'removed' })
    exit.state.answer = { status: 'approved', approvedAt: null }
    at('2027-02-09T15:02:00Z')
    await exit.runner.tick()
    expect(await exit.googleOf(id)).toMatchObject({ state: 'done' })
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('asks again for the e-mail when nobody answers, then leaves it by hand and takes it back with a new ask', async () => {
    const id = await openExit('00000000-0000-4000-8000-0000000000f4', 'Valdir')
    const exit = serviceOf(id)
    exit.state.google = notApproved()
    await exit.mail.choose(viewer(people.manager), id, null)
    await exit.runner.run(id)
    exit.state.answer = { status: 'expired', approvedAt: null }
    for (const day of ['10', '11', '12']) {
      at(`2027-02-${day}T16:00:00Z`)
      await exit.desk.tick()
      await exit.runner.tick()
    }
    const texts = exit.notices.map((notice) => notice.text)
    expect(texts.filter((text) => text.includes('ainda está aberto'))).toEqual([])
    expect(texts[1]).toContain('Falta suspender o e-mail, encerrar o Slack')
    expect(texts.some((text) => text.includes('parou de pedir o ok da saída de Valdir'))).toBe(true)
    expect(await exit.googleOf(id)).toMatchObject({
      state: 'manual',
      reason: expect.stringContaining('venceu sem resposta'),
    })
    expect(await exit.slackOf(id)).toMatchObject({ state: 'manual' })
    exit.state.answer = { status: 'waiting_ok', approvedAt: null }
    await exit.desk.renew(luana, id)
    expect([await exit.googleOf(id), await exit.slackOf(id)]).toMatchObject([
      { state: 'pending' },
      { state: 'pending' },
    ])
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })

  it('does not insist on the mail when that step is off in the service', async () => {
    at('2027-02-09T23:30:00Z')
    const id = await confirmedExit('00000000-0000-4000-8000-0000000000e6', 'Sol', 'paid', '2027-02-22')
    const exit = serviceOf(id)
    await exit.runner.run(id)
    await exit.mail.choose(viewer(people.manager), id, people.peer)
    exit.state.answer = { status: 'approved', approvedAt: null }
    exit.state.fail = new ExecutorFailure('not_enabled', 'Este passo ainda não está ligado.')
    await exit.desk.tick()
    expect(exit.state.acts).toEqual(['mail'])
    expect((await exit.outputOf(id)).mail).toMatchObject({
      state: 'manual',
      reason: 'Este passo ainda não está ligado.',
    })
    await flows.engine.cancel(luana, id, 'Teste do serviço')
  })
})
