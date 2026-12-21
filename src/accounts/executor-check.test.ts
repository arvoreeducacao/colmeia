import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { ExecutorFailure } from '../access/ports.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Person, Role } from '../core/types.js'
import {
  CHECK_NAME,
  createExecutorCheckRoutes,
  type ExecutorCheckEntry,
  type ExecutorStatus,
} from './executor-check.js'
import type { ExecutorServiceClient, ServiceOrder } from './executor-service.js'

const metabase = { id: 'metabase', name: 'Metabase', grant: true, revoke: true }
const readStatus: ExecutorStatus = {
  mode: 'read',
  readAt: '2026-12-20T12:00:00.000Z',
  error: null,
  systems: [metabase, { id: 'pritunl', name: 'Pritunl', grant: false, revoke: true }],
}
const person = { id: 'p1', workEmail: 'ana.souza@example.com' } as Person

function setup(
  options: {
    status?: ExecutorStatus
    client?: ExecutorServiceClient | null
    answer?: () => Promise<{
      outcome: 'done' | 'absent' | 'existing' | 'needs_person'
      detail: string | null
    }>
  } = {},
) {
  const orders: ServiceOrder[] = []
  const entries: ExecutorCheckEntry[] = []
  const client: ExecutorServiceClient = {
    accounts: async () => [],
    systems: async () => [metabase],
    order: async (order) => {
      orders.push(order)
      return options.answer ? options.answer() : { outcome: 'done', detail: null }
    },
  }
  const routes = createExecutorCheckRoutes({
    status: () => options.status ?? readStatus,
    client: options.client === null ? undefined : (options.client ?? client),
    people: { listPeople: async () => [person] },
    domains: ['Example.com'],
    audit: (entry) => entries.push(entry),
  })
  const as = (roles: Role[]) => {
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', { personId: 'admin-1', roles })
      await next()
    })
    app.route('/', routes)
    return app
  }
  const check = (roles: Role[], body: unknown) =>
    as(roles).request('/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  return { as, check, orders, entries }
}

const grant = { action: 'grant', system: 'metabase', email: 'Teste-Colmeia-metabase@example.com' }

describe('executor status', () => {
  it('shows the systems the service lists to the people team, without the check form', async () => {
    const { as } = setup()
    const response = await as(['people_team']).request('/')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ...readStatus, canCheck: false })
  })

  it('offers the check form to an admin when the service is read', async () => {
    const { as } = setup()
    expect(await (await as(['admin']).request('/')).json()).toMatchObject({ canCheck: true })
  })

  it('is closed to everyone else', async () => {
    const { as } = setup()
    expect((await as([]).request('/')).status).toBe(403)
  })
})

describe('executor check', () => {
  it('orders one grant for a check address and logs who asked and what came back', async () => {
    const { check, orders, entries } = setup()
    const response = await check(['admin'], grant)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ outcome: 'done', detail: null })
    expect(orders).toEqual([
      {
        action: 'grant',
        system: 'metabase',
        email: 'teste-colmeia-metabase@example.com',
        name: CHECK_NAME,
        scope: null,
        githubLogin: null,
      },
    ])
    expect(entries).toEqual([
      {
        by: 'admin-1',
        action: 'grant',
        system: 'metabase',
        email: 'teste-colmeia-metabase@example.com',
        outcome: 'done',
        detail: null,
      },
    ])
  })

  it('orders a revoke the same way', async () => {
    const { check, orders } = setup({ answer: async () => ({ outcome: 'absent', detail: null }) })
    const response = await check(['admin'], { ...grant, action: 'revoke' })
    expect(await response.json()).toEqual({ outcome: 'absent', detail: null })
    expect(orders.map((order) => order.action)).toEqual(['revoke'])
  })

  it('is only for admins, and only once the service is configured', async () => {
    expect((await setup().check(['people_team'], grant)).status).toBe(403)
    expect((await setup({ client: null }).check(['admin'], grant)).status).toBe(403)
    expect((await setup({ status: { ...readStatus, mode: 'off' } }).check(['admin'], grant)).status).toBe(403)
  })

  it('never touches an address that is not a check address or that belongs to a person', async () => {
    const cases: [unknown, number, string][] = [
      [{ ...grant, email: 'ana.souza@example.com' }, 422, 'not_a_check_address'],
      [{ ...grant, email: 'teste-colmeia@other.org' }, 422, 'not_a_check_address'],
      [{ ...grant, email: 'teste-colmeia@example.com.evil.org' }, 422, 'not_a_check_address'],
      [{ ...grant, email: 'not-an-email' }, 400, 'invalid_body'],
      [{ ...grant, system: 'Metabase!' }, 400, 'invalid_body'],
      [{ ...grant, action: 'delete' }, 400, 'invalid_body'],
      [{ ...grant, system: 'github' }, 422, 'unknown_system'],
      [{ ...grant, system: 'pritunl' }, 422, 'not_enabled'],
    ]
    for (const [body, status, error] of cases) {
      const { check, orders } = setup()
      const response = await check(['admin'], body)
      expect(response.status).toBe(status)
      expect(await response.json()).toEqual({ error })
      expect(orders).toEqual([])
    }
    const owned = { id: 'p2', workEmail: 'teste-colmeia-metabase@example.com' } as Person
    const routes = createExecutorCheckRoutes({
      status: () => readStatus,
      client: {
        accounts: async () => [],
        systems: async () => [],
        order: async () => ({ outcome: 'done', detail: null }),
      },
      people: { listPeople: async () => [owned] },
      domains: ['example.com'],
      audit: () => undefined,
    })
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', { personId: 'admin-1', roles: ['admin'] })
      await next()
    })
    app.route('/', routes)
    const response = await app.request('/check', { method: 'POST', body: JSON.stringify(grant) })
    expect(await response.json()).toEqual({ error: 'belongs_to_a_person' })
  })

  it('logs and returns a refusal of the service without anything but its code and detail', async () => {
    const { check, entries } = setup({
      answer: async () => {
        throw new ExecutorFailure('not_enabled', 'O Metabase está desligado no serviço.')
      },
    })
    const response = await check(['admin'], grant)
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: 'not_enabled',
      detail: 'O Metabase está desligado no serviço.',
    })
    expect(entries).toEqual([expect.objectContaining({ outcome: 'not_enabled' })])
    expect(JSON.stringify(entries)).not.toMatch(/secret|token|authorization|x-colmeia/i)
  })

  it('hides an unexpected error behind a plain message', async () => {
    const { check, entries } = setup({
      answer: async () => {
        throw new Error('socket hang up with client-value')
      },
    })
    const response = await check(['admin'], grant)
    expect(await response.json()).toEqual({
      error: 'failed',
      detail: 'Não deu para falar com o serviço de acessos.',
    })
    expect(JSON.stringify(entries)).not.toContain('client-value')
  })
})
