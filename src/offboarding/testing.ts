import { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway } from '../agents/fake-gateway.js'
import type { ModelCall } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Role, Viewer } from '../core/types.js'
import { openTestDatabase } from '../db/test-database.js'
import { createFlowsModule } from '../flows/index.js'
import { createFakeCalendar } from '../recruiting/ports.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { createOffboardingModule } from './index.js'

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

export const testPerson = (id: string, name: string, leaderId: string | null): Person => ({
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
export const helena = viewer(people.peopleTeam, 'people_team')
export const marcos = viewer(people.manager)

export const asked = {
  reason: 'Outra oportunidade de trabalho',
  comment: 'Recebi uma proposta que não dá para recusar',
}

export async function openExits() {
  const { pool, close } = await openTestDatabase()
  const clock = { now: new Date('2027-01-11T12:00:00Z') }
  const vault = await createTestVault(pool)
  const core = new CoreStore(pool, vault)
  const sessions = new SessionStore(pool, () => clock.now.getTime())
  const cookies = new Map<string, string>()
  const addPerson = async (person: Person, role?: Role) => {
    await core.upsertPerson(person)
    if (role) await sessions.grantRole(person.id, role)
    cookies.set(person.id, `colmeia_session=${(await sessions.create(person.id)).token}`)
  }
  await addPerson(testPerson(people.ceo, 'Ana', null), 'admin')
  await addPerson(testPerson(people.manager, 'Marcos', people.ceo))
  await addPerson(testPerson(people.analyst, 'Lara', people.manager))
  await addPerson(testPerson(people.peer, 'Pedro', people.manager))
  await addPerson(testPerson(people.peopleTeam, 'Helena', people.ceo), 'people_team')
  await addPerson(testPerson(people.payroll, 'Paula', people.ceo), 'payroll')

  const gateway = createFakeGateway({
    offboarding_exit: {
      exitType: 'Demissão pela empresa',
      reason: 'Reestruturação do time',
      lastDay: '2027-01-20',
      notice: 'paid',
    },
    offboarding_conversation: { points: ['Agradeça', 'Diga o último dia', 'Explique os próximos passos'] },
  })
  gateway.answer('flow_plan', (call: ModelCall<unknown>) => ({
    templateId: /Template (\S+) "Desligamento"/.exec(call.prompt)?.[1] ?? '',
    templateReason: 'Desligamento CLT.',
    summary: 'Resumo do pedido.',
    skip: [],
    missing: [],
  }))
  const now = () => clock.now
  const timeZone = 'America/Sao_Paulo'
  const flows = createFlowsModule({ pool, core, gateway, now, timeZone })
  const offboarding = createOffboardingModule({
    pool,
    vault,
    roles: sessions,
    engine: flows.engine,
    core,
    gateway,
    actions: new AgentActionLog(pool),
    calendar: createFakeCalendar(),
    timeZone,
    now,
  })
  await flows.engine.seedStarters()
  const app = createApp({ config, sessions, core, flows, offboarding })

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  const stepOf = async (id: string, key: string) => {
    const step = (await flows.engine.stepsOf(id)).find((item) => item.key === key)
    if (!step) throw new Error(`no step ${key}`)
    return step
  }
  const accept = async (id: string) => {
    await flows.engine.approvePlan(helena, id)
    await flows.engine.approveStep(helena, id, 'exit')
    return id
  }
  const requestDismissal = async (personId: string = people.analyst) => {
    const started = await call(people.manager, 'POST', '/api/offboarding/requests', {
      personIds: [personId],
      text: 'Reestruturação do time',
      lastDay: '2027-01-20',
    })
    return started.body.created[0].requestId as string
  }
  const requestLeave = async (personId: string = people.analyst) => {
    const { reasons } = (await call(people.peopleTeam, 'GET', '/api/offboarding/reasons')).body
    await call(people.peopleTeam, 'PUT', '/api/offboarding/settings', { ownAsks: true })
    await call(personId, 'POST', '/api/offboarding/mine', {
      lastDay: '2027-02-10',
      reasonId: reasons.find((item: { name: string }) => item.name === asked.reason).id,
      comment: asked.comment,
      email: 'someone@home.example.org',
    })
    const [request] = await flows.engine.openOfPerson('offboarding', personId)
    if (!request) throw new Error('no request')
    return request.id
  }
  const cancelOpen = async (...personIds: string[]) => {
    for (const personId of personIds)
      for (const open of await flows.engine.openOfPerson('offboarding', personId))
        await flows.engine.cancel(helena, open.id, 'Fim do teste')
  }
  return {
    pool,
    close,
    clock,
    core,
    gateway,
    engine: flows.engine,
    addPerson,
    call,
    stepOf,
    accept,
    requestDismissal,
    requestLeave,
    cancelOpen,
  }
}

export type Exits = Awaited<ReturnType<typeof openExits>>
