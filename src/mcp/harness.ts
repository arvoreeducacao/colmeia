import { Hono } from 'hono'
import { type AuthEnv, requireViewer } from '../auth/middleware.js'
import type { SessionStore } from '../auth/sessions.js'
import { createPagesModule } from '../careers/pages/index.js'
import { people } from '../core/fixtures.js'
import type { Person, Viewer } from '../core/types.js'
import { InMemoryTimeClockRepository } from '../time/repository.js'
import { memoryPeople, memoryTimeline, testPerson } from '../time/testing.js'
import { InMemoryTimeOffRepository } from '../time/time-off/repository.js'
import { createTimeOffRoutes } from '../time/time-off/routes.js'
import { TimeOffService } from '../time/time-off/service.js'
import { createMcpRoutes } from './index.js'
import { createInMemoryOAuthStore } from './store.js'
import type { McpPeople } from './tools.js'

export const base = 'https://people.example.com'
const team = '00000000-0000-4000-8000-0000000000b1'
const position = '00000000-0000-4000-8000-0000000000c1'

export const davi: Person = {
  id: people.analyst,
  name: 'Davi Teste',
  preferredName: 'Davi',
  workEmail: 'davi@example.com',
  positionId: position,
  teamId: team,
  leaderId: people.manager,
  status: 'active',
  startDate: '2024-03-01',
  endDate: null,
}
const carla: Person = {
  ...davi,
  id: people.manager,
  name: 'Carla Teste',
  preferredName: null,
  leaderId: null,
}

const roles: Record<string, Viewer['roles']> = {
  [people.analyst]: ['employee'],
  [people.peopleTeam]: ['employee', 'people_team'],
}

type RpcBody = {
  result?: { [key: string]: unknown; tools?: unknown; protocolVersion?: string }
  error?: { code: number; message: string }
}

type Recorded = { method: string; path: string; body: unknown; viewer: Viewer }

export function mcpHarness() {
  const reads: { viewer: Viewer; personId: string; field: string; purpose: string }[] = []
  const recruitingCalls: Recorded[] = []
  const directory = memoryPeople([
    testPerson(people.manager, 'Carla Teste', null, { teamId: team }),
    testPerson(people.analyst, 'Davi Teste', people.manager, { teamId: team }),
  ])
  const timeOff = new TimeOffService({
    repository: new InMemoryTimeOffRepository(),
    leaves: new InMemoryTimeClockRepository(),
    people: directory,
    timeline: memoryTimeline(),
    timeZone: 'America/Sao_Paulo',
    extraDaysOff: [],
    now: () => new Date('2026-12-15T12:00:00-03:00'),
  })
  const pages = createPagesModule({ people: { getPerson: async () => undefined } })
  const recruiting = new Hono<AuthEnv>()
  recruiting.all('*', async (c) => {
    const text = await c.req.text()
    recruitingCalls.push({
      method: c.req.method,
      path: c.req.path + (new URL(c.req.url).search || ''),
      body: text ? JSON.parse(text) : undefined,
      viewer: c.get('viewer'),
    })
    return c.json({ echoed: true }, c.req.method === 'POST' ? 201 : 200)
  })
  const api = new Hono<AuthEnv>()
  api.use('*', requireViewer({ viewer: async () => undefined } as unknown as SessionStore))
  api.route('/time/time-off', createTimeOffRoutes(timeOff))
  api.route('/careers/pages', pages.routes)
  api.route('/recruiting', recruiting)
  const peopleSource: McpPeople & { getPerson(id: string): Promise<Person | undefined> } = {
    getPerson: async (id) => [davi, carla].find((person) => person.id === id),
    listTeams: async () => [{ id: team, name: 'Vendas', parentId: null, leadId: people.manager }],
    listPositions: async () => [{ id: position, title: 'SDR', level: 'Júnior', track: 'individual' }],
    directReports: async () => [],
    readField: async (viewer, personId, field, purpose) => {
      if (field === 'salary') throw new Error('vault down for 1234.56')
      reads.push({ viewer, personId, field, purpose })
      return field === 'phone' ? '+55 21 90000-0000' : null
    },
  }
  const store = createInMemoryOAuthStore()
  const logs: string[] = []
  const app = createMcpRoutes({
    baseUrl: base,
    secret: 's'.repeat(32),
    store,
    sessions: {
      viewer: async () => undefined,
      viewerOf: async (id) => (roles[id] ? { personId: id, roles: roles[id] } : undefined),
    },
    people: peopleSource,
    api,
    log: (line) => logs.push(line),
  })
  const client = store.addClient({ name: 'Claude Code', redirectUris: ['http://localhost:1/cb'] })
  const tokenFor = async (personId: string) =>
    store.issue('access', { clientId: (await client).id, personId, scope: 'colmeia' }, 60_000)
  let sequence = 0
  const rpc = async (
    personId: string,
    method: string,
    params?: unknown,
    headers: Record<string, string> = {},
  ) => {
    sequence += 1
    const response = await app.request('/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await tokenFor(personId)}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: sequence, method, params }),
    })
    return { response, body: (await response.json()) as RpcBody }
  }
  const call = async (personId: string, name: string, args: Record<string, unknown> = {}) => {
    const { body } = await rpc(personId, 'tools/call', { name, arguments: args })
    const result = body.result as unknown as { content: { text: string }[]; isError: boolean }
    return { isError: result.isError, data: JSON.parse(result.content[0]?.text ?? 'null') }
  }
  return { app, rpc, call, reads, recruitingCalls, logs, tokenFor }
}
