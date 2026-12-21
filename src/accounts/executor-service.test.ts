import { describe, expect, it, vi } from 'vitest'
import { ExecutorFailure } from '../access/ports.js'
import { ids, person } from '../access/testing.js'
import type { Person } from '../core/types.js'
import { sha256Hex } from './caller-identity.js'
import { loadAccountsConfig } from './config.js'
import { executorReadersOf } from './executor-readers.js'
import {
  createExecutorServiceClient,
  createServiceExecutor,
  type ExecutorServiceClient,
  executorServiceConfigOf,
  mergeExecutors,
  type ServiceOrder,
  type ServiceOutcome,
  type ServiceSystem,
  serviceExecutorsOf,
} from './executor-service.js'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { accessSystemOf, createAccountsModule, executorsOf } from './index.js'
import { executorReadSystemIds, ReadingUnavailable } from './types.js'

const base = 'https://executor.example.com'
const env = {
  ACCESS_EXECUTOR_URL: `${base}/`,
  INTERNAL_ACCESS_CLIENT_ID: 'client-id.access',
  INTERNAL_ACCESS_CLIENT_SECRET: 'client-value',
}
const config = {
  baseUrl: base,
  accessHeaders: { 'cf-access-client-id': 'id', 'cf-access-client-secret': 'value' },
}
const credentials = async () => ({
  accessKeyId: 'task-id',
  secretAccessKey: 'task-value',
  sessionToken: 'task-token',
})
const at = new Date('2026-12-15T15:00:00.000Z')

const leaver = person(ids.bruno, 'Bruno Tavares', { status: 'offboarded', endDate: '2026-12-15' })
const arriving = person(ids.ana, 'Ana Lima', { status: 'candidate_hired' })

type Signed = { headers: { key: string; value: string }[] }
const identityOf = (value: string | null) => JSON.parse(decodeURIComponent(value ?? '')) as Signed

const system = (id: string, flags: Partial<ServiceSystem> = {}): ServiceSystem => ({
  id,
  name: id === 'github' ? 'GitHub' : 'Dokploy',
  grant: true,
  revoke: true,
  ...flags,
})

function scripted(answers: ServiceOutcome[]) {
  const orders: ServiceOrder[] = []
  const client: ExecutorServiceClient = {
    accounts: async () => [],
    systems: async () => [],
    order: async (order) => {
      orders.push(order)
      const next = answers.shift()
      if (!next) throw new Error('no scripted answer')
      return next
    },
  }
  return { client, orders }
}

const peopleOf = (people: Person[]) => ({ listPeople: async () => people })

describe('executor service config', () => {
  it('is off by default, even with the address set', () => {
    expect(executorServiceConfigOf({})).toBeNull()
    expect(loadAccountsConfig({})).toMatchObject({
      executorMode: 'off',
      executorService: null,
      arrivalGrants: false,
    })
    expect(loadAccountsConfig(env)).toMatchObject({ executorMode: 'off', executorService: null })
  })

  it('reads the mode and refuses a mode it does not know or one without the address', () => {
    expect(loadAccountsConfig({ ...env, ACCESS_EXECUTOR_MODE: 'read' })).toMatchObject({
      executorMode: 'read',
      executorService: { baseUrl: base },
    })
    expect(loadAccountsConfig({ ...env, ACCESS_EXECUTOR_MODE: 'on' }).executorMode).toBe('on')
    expect(() => loadAccountsConfig({ ...env, ACCESS_EXECUTOR_MODE: 'yes' })).toThrow('off, read or on')
    expect(() => loadAccountsConfig({ ACCESS_EXECUTOR_MODE: 'read' })).toThrow('ACCESS_EXECUTOR_URL')
  })

  it('needs the service token and an https address', () => {
    expect(executorServiceConfigOf(env)).toEqual({
      baseUrl: base,
      accessHeaders: { 'cf-access-client-id': 'client-id.access', 'cf-access-client-secret': 'client-value' },
    })
    expect(() => executorServiceConfigOf({ ACCESS_EXECUTOR_URL: base })).toThrow('INTERNAL_ACCESS_CLIENT_ID')
    expect(() =>
      executorServiceConfigOf({ ...env, ACCESS_EXECUTOR_URL: 'http://executor.example.com' }),
    ).toThrow('https')
    expect(loadAccountsConfig({ ...env, ACCESS_ARRIVAL_GRANTS: 'on' }).arrivalGrants).toBe(true)
  })
})

describe('executor service client', () => {
  it('signs each order with the body hash and sends the service token', async () => {
    const { fetcher, calls } = fakeFetch({ [`${base}/internal/colmeia/access`]: [{ outcome: 'done' }] })
    const client = createExecutorServiceClient(config, { fetcher, credentials, now: () => at })
    const order: ServiceOrder = {
      action: 'revoke',
      system: 'dokploy',
      email: 'bruno.tavares@example.com',
      name: 'Bruno Tavares',
      scope: null,
      githubLogin: null,
    }
    expect(await client.order(order)).toEqual({ outcome: 'done', detail: null })
    const [call] = calls
    expect(call?.init?.method).toBe('POST')
    expect(call?.init?.body).toBe(JSON.stringify(order))
    expect(headerOf(call, 'cf-access-client-id')).toBe('id')
    expect(headerOf(call, 'cf-access-client-secret')).toBe('value')
    const bodyHash = sha256Hex(JSON.stringify(order))
    expect(headerOf(call, 'x-colmeia-body-sha256')).toBeNull()
    const identity = identityOf(headerOf(call, 'x-colmeia-identity'))
    expect(identity.headers.find((item) => item.key === 'x-colmeia-body-sha256')?.value).toBe(bodyHash)
    expect(identity.headers.find((item) => item.key === 'x-amz-security-token')?.value).toBe('task-token')
    expect(JSON.stringify(call?.init?.headers)).not.toContain('task-value')
  })

  it('lists the systems with a signed empty body', async () => {
    const { fetcher, calls } = fakeFetch({
      [`${base}/internal/colmeia/systems`]: [
        { systems: [{ id: 'dokploy', name: 'Dokploy', grant: true, revoke: true }] },
      ],
    })
    const client = createExecutorServiceClient(config, { fetcher, credentials, now: () => at })
    expect(await client.systems()).toEqual([{ id: 'dokploy', name: 'Dokploy', grant: true, revoke: true }])
    expect(calls[0]?.init?.method).toBe('GET')
    expect(calls[0]?.init?.body).toBeUndefined()
    const identity = identityOf(headerOf(calls[0], 'x-colmeia-identity'))
    expect(identity.headers.find((item) => item.key === 'x-colmeia-body-sha256')?.value).toBe(sha256Hex(''))
  })

  it('refuses a systems answer it does not understand', async () => {
    const { fetcher } = fakeFetch({
      [`${base}/internal/colmeia/systems`]: [
        { systems: [{ id: 'Bad Id', name: 'x', grant: 1, revoke: true }] },
      ],
    })
    const client = createExecutorServiceClient(config, { fetcher, credentials })
    await expect(client.systems()).rejects.toMatchObject({ code: 'unexpected_answer' })
  })

  it('reads a refused or failed systems answer as a reason the people team can read', async () => {
    const { fetcher } = fakeFetch({
      [`${base}/internal/colmeia/systems`]: [
        { status: 403, body: {} },
        { status: 500, body: {} },
      ],
    })
    const client = createExecutorServiceClient(config, { fetcher, credentials })
    await expect(client.systems()).rejects.toMatchObject({ code: 'identity_refused' })
    await expect(client.systems()).rejects.toMatchObject({
      code: 'service_error',
      message: 'O serviço de acessos respondeu com erro (500).',
    })
  })

  it('turns every failure into a reason the people team can read, without secrets', async () => {
    const order: ServiceOrder = {
      action: 'grant',
      system: 'github',
      email: 'ana.lima@example.com',
      name: 'Ana Lima',
      scope: 'devs',
      githubLogin: null,
    }
    const cases: [unknown, string][] = [
      [{ status: 403 }, 'O serviço de acessos recusou a identidade da Colmeia.'],
      [{ status: 502 }, 'O serviço de acessos respondeu com erro (502).'],
      [{ outcome: 'maybe' }, 'O serviço de acessos respondeu de um jeito inesperado.'],
      [
        { status: 409, body: { error: 'not_enabled', detail: 'Remoção do Dokploy desligada.' } },
        'Remoção do Dokploy desligada.',
      ],
      [
        { status: 502, body: { error: 'failed', detail: 'O Dokploy não respondeu.' } },
        'O Dokploy não respondeu.',
      ],
      [{ status: 500, body: { error: 'failed' } }, 'O serviço de acessos respondeu com erro (500).'],
    ]
    for (const [answer, reason] of cases) {
      const { fetcher } = fakeFetch({ [`${base}/internal/colmeia/access`]: [answer] })
      const client = createExecutorServiceClient(config, { fetcher, credentials })
      await expect(client.order(order)).rejects.toMatchObject({ message: reason })
    }
    const offline = createExecutorServiceClient(config, {
      fetcher: (async () => {
        throw new Error('connect ECONNREFUSED with internal detail')
      }) as typeof fetch,
      credentials,
    })
    await expect(offline.order(order)).rejects.toMatchObject({
      code: 'service_unreachable',
      message: 'Não deu para falar com o serviço de acessos.',
    })
    const anonymous = createExecutorServiceClient(config, {
      fetcher: fakeFetch({}).fetcher,
      credentials: async () => {
        throw new Error('no container credentials')
      },
    })
    await expect(anonymous.order(order)).rejects.toMatchObject({ code: 'identity_missing' })
  })

  it('uses the refusal code and falls back when the body is not the executor answer', async () => {
    const order: ServiceOrder = {
      action: 'revoke',
      system: 'nope',
      email: 'a@example.com',
      name: 'A',
      scope: null,
      githubLogin: null,
    }
    const cases: [unknown, string, string][] = [
      [
        { status: 404, body: { error: 'unknown_system', detail: 'Sistema desconhecido.' } },
        'unknown_system',
        'Sistema desconhecido.',
      ],
      [
        { status: 502, body: { error: 'Bad Code!', detail: 'x' } },
        'service_error',
        'O serviço de acessos respondeu com erro (502).',
      ],
      [
        { status: 409, body: { error: 'not_enabled', detail: '   ' } },
        'not_enabled',
        'O serviço de acessos respondeu com erro (409).',
      ],
    ]
    for (const [answer, code, message] of cases) {
      const { fetcher } = fakeFetch({ [`${base}/internal/colmeia/access`]: [answer] })
      const client = createExecutorServiceClient(config, { fetcher, credentials })
      await expect(client.order(order)).rejects.toMatchObject({ code, message })
    }
    const html = createExecutorServiceClient(config, {
      fetcher: (async () => new Response('<html>blocked</html>', { status: 403 })) as typeof fetch,
      credentials,
    })
    await expect(html.order(order)).rejects.toMatchObject({ code: 'identity_refused' })
    const gateway = createExecutorServiceClient(config, {
      fetcher: (async () => new Response('<html>bad gateway</html>', { status: 502 })) as typeof fetch,
      credentials,
    })
    await expect(gateway.order(order)).rejects.toMatchObject({
      code: 'service_error',
      message: 'O serviço de acessos respondeu com erro (502).',
    })
  })

  it('keeps the detail short and on one line', async () => {
    const long = `Precisa\nde alguém   ${'x'.repeat(400)}`
    const { fetcher } = fakeFetch({
      [`${base}/internal/colmeia/access`]: [{ outcome: 'needs_person', detail: long }],
    })
    const client = createExecutorServiceClient(config, { fetcher, credentials })
    const answer = await client.order({
      action: 'revoke',
      system: 'dokploy',
      email: 'a@example.com',
      name: 'A',
      scope: null,
      githubLogin: null,
    })
    expect(answer.detail?.startsWith('Precisa de alguém x')).toBe(true)
    expect(answer.detail).toHaveLength(300)
  })
})

describe('service executor', () => {
  it('removes the account of a person who left and reports what the service found', async () => {
    const { client, orders } = scripted([
      { outcome: 'done', detail: null },
      { outcome: 'absent', detail: null },
    ])
    const executor = createServiceExecutor(system('github'), client, {
      people: peopleOf([leaver]),
      githubLogin: async () => 'bruno-gh',
    })
    expect(executor).toMatchObject({ systemId: 'github', removesWholeAccount: true, findsAccount: true })
    const grant = {
      id: 'g',
      personId: leaver.id,
      systemId: 'github',
      scope: null,
      source: 'manual' as const,
      positionId: null,
      status: 'active' as const,
      grantedAt: '',
      revokedAt: null,
      accountRef: null,
    }
    expect(await executor.revoke(leaver, grant)).toEqual({ outcome: 'removed' })
    expect(await executor.revoke(leaver, grant)).toEqual({ outcome: 'absent' })
    expect(orders[0]).toEqual({
      action: 'revoke',
      system: 'github',
      email: 'bruno.tavares@example.com',
      name: 'Bruno Tavares',
      scope: null,
      githubLogin: 'bruno-gh',
    })
  })

  it('never orders a removal for a person who is still in the company', async () => {
    const { client, orders } = scripted([])
    const stale = { ...leaver }
    const executor = createServiceExecutor(system('dokploy'), client, {
      people: peopleOf([{ ...leaver, status: 'active', endDate: null }]),
    })
    await expect(executor.revoke(stale, {} as never)).rejects.toMatchObject({ code: 'still_here' })
    expect(orders).toEqual([])
  })

  it('keeps the task open with the service detail when a person must act first', async () => {
    const { client } = scripted([
      { outcome: 'needs_person', detail: 'Há um app do GitHub instalado pela conta desta pessoa.' },
      { outcome: 'needs_person', detail: null },
    ])
    const executor = createServiceExecutor(system('github'), client, { people: peopleOf([leaver]) })
    await expect(executor.revoke(leaver, {} as never)).rejects.toEqual(
      new ExecutorFailure('needs_person', 'Há um app do GitHub instalado pela conta desta pessoa.'),
    )
    await expect(executor.revoke(leaver, {} as never)).rejects.toMatchObject({
      message: 'O GitHub precisa de alguém da engenharia antes.',
    })
  })

  it('grants with the package scope and keeps the work e-mail as the account', async () => {
    const { client, orders } = scripted([
      { outcome: 'done', detail: null },
      { outcome: 'existing', detail: null },
      { outcome: 'absent', detail: null },
    ])
    const executor = createServiceExecutor(system('github'), client, { people: peopleOf([arriving]) })
    expect(await executor.grant?.(arriving, { groups: ['devs'] })).toEqual({
      outcome: 'created',
      accountRef: 'ana.lima@example.com',
    })
    expect(orders[0]).toMatchObject({ action: 'grant', scope: 'devs', email: 'ana.lima@example.com' })
    expect(await executor.grant?.(arriving, {})).toMatchObject({ outcome: 'existing' })
    expect(orders[1]?.scope).toBeNull()
    await expect(executor.grant?.(arriving, {})).rejects.toMatchObject({ code: 'unexpected_answer' })
  })

  it('leaves the Slack grant to the sign-up link', () => {
    const { client } = scripted([])
    expect(createServiceExecutor(system('slack'), client, { people: peopleOf([]) }).grant).toBeUndefined()
  })

  it('has no grant when the service only removes, and needs a work e-mail', async () => {
    const { client } = scripted([])
    const removeOnly = createServiceExecutor(system('dokploy', { grant: false }), client, {
      people: peopleOf([]),
    })
    expect(removeOnly.grant).toBeUndefined()
    const noEmail = { ...leaver, workEmail: ' ' }
    const executor = createServiceExecutor(system('dokploy'), client, { people: peopleOf([noEmail]) })
    await expect(executor.revoke(noEmail, {} as never)).rejects.toMatchObject({ code: 'no_work_email' })
  })

  it('keeps AWS, Google and the platform with their own executors and skips systems it cannot remove from', () => {
    const { client } = scripted([])
    const executors = serviceExecutorsOf(
      [
        system('aws'),
        system('google'),
        system('arvore'),
        system('github'),
        system('cloudflare-login', { revoke: false }),
      ],
      client,
      { people: peopleOf([]) },
    )
    expect(executors.map((executor) => executor.systemId)).toEqual(['github'])
    const own = [
      { systemId: 'aws', revoke: async () => ({ outcome: 'absent' as const }) },
      { systemId: 'github', revoke: async () => ({ outcome: 'absent' as const }) },
    ]
    const merged = mergeExecutors(own, executors)
    expect(merged.map((executor) => executor.systemId)).toEqual(['aws', 'github'])
    expect(merged[1]).toBe(executors[0])
  })
})

describe('executor service account lists', () => {
  const listed = (body: unknown, status = 200) =>
    fakeFetch({ [`${base}/internal/colmeia/accounts?system=pritunl`]: [{ status, body }] })

  it('reads the accounts of a system with a signed empty body', async () => {
    const { fetcher, calls } = listed({
      accounts: [
        { id: 'o1/u1', emails: [' Ana@Example.com '], name: 'Ana', login: 'ana', active: true },
        { id: 'o1/u2', emails: [], name: null, login: null, active: false },
      ],
    })
    const client = createExecutorServiceClient(config, { fetcher, credentials, now: () => at })
    expect(await client.accounts('pritunl')).toEqual([
      { id: 'o1/u1', emails: ['ana@example.com'], name: 'Ana', login: 'ana', active: true },
      { id: 'o1/u2', emails: [], name: null, login: null, active: false },
    ])
    const [call] = calls
    expect(call?.init?.method).toBe('GET')
    const identity = identityOf(headerOf(call, 'x-colmeia-identity'))
    expect(identity.headers.find((item) => item.key === 'x-colmeia-body-sha256')?.value).toBe(sha256Hex(''))
  })

  it('signs each call in its own second, so the service does not take two reads as a replay', async () => {
    const { fetcher, calls } = fakeFetch({
      [`${base}/internal/colmeia/accounts?system=pritunl`]: [{ accounts: [] }, { accounts: [] }],
      [`${base}/internal/colmeia/systems`]: [{ systems: [] }],
    })
    const client = createExecutorServiceClient(config, { fetcher, credentials, now: () => at })
    await Promise.all([client.accounts('pritunl'), client.accounts('pritunl'), client.systems()])
    const stamps = calls.map(
      (call) =>
        identityOf(headerOf(call, 'x-colmeia-identity')).headers.find((item) => item.key === 'x-amz-date')
          ?.value,
    )
    expect(new Set(stamps).size).toBe(3)
  })

  it('turns a system the service cannot list into a reading with the reason', async () => {
    const { fetcher } = listed(
      { error: 'not_listable', reason: 'O serviço de acessos não tem a credencial do Pritunl.' },
      409,
    )
    const client = createExecutorServiceClient(config, { fetcher, credentials, now: () => at })
    const error = await client.accounts('pritunl').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ReadingUnavailable)
    expect((error as ReadingUnavailable).reason).toBe('O serviço de acessos não tem a credencial do Pritunl.')
  })

  it('uses a plain reason when the refusal has none, and fails when the refusal is not one it knows', async () => {
    const bare = listed({ error: 'not_listable' }, 409)
    const error = await createExecutorServiceClient(config, {
      fetcher: bare.fetcher,
      credentials,
      now: () => at,
    })
      .accounts('pritunl')
      .catch((caught: unknown) => caught)
    expect((error as ReadingUnavailable).reason).toBe(
      'O serviço de acessos não lista as contas desse sistema.',
    )
    const odd = listed({ error: 'busy' }, 409)
    await expect(
      createExecutorServiceClient(config, { fetcher: odd.fetcher, credentials, now: () => at }).accounts(
        'pritunl',
      ),
    ).rejects.toMatchObject({ code: 'busy' })
  })

  it('cuts a long name instead of dropping the whole list', async () => {
    const { fetcher } = listed({
      accounts: [{ id: 'u1', emails: [], name: 'x'.repeat(500), login: null, active: true }],
    })
    const [account] = await createExecutorServiceClient(config, {
      fetcher,
      credentials,
      now: () => at,
    }).accounts('pritunl')
    expect(account?.name).toHaveLength(200)
  })

  it('fails with the service detail, a refused identity or an answer it does not understand', async () => {
    const failing = listed(
      { error: 'failed', detail: 'Não consegui ler as contas do Pritunl: erro 503.' },
      502,
    )
    await expect(
      createExecutorServiceClient(config, { fetcher: failing.fetcher, credentials, now: () => at }).accounts(
        'pritunl',
      ),
    ).rejects.toMatchObject({ code: 'failed', message: 'Não consegui ler as contas do Pritunl: erro 503.' })
    const refused = listed({ error: 'unauthorized' }, 401)
    await expect(
      createExecutorServiceClient(config, { fetcher: refused.fetcher, credentials, now: () => at }).accounts(
        'pritunl',
      ),
    ).rejects.toMatchObject({ code: 'identity_refused' })
    const odd = listed({ accounts: [{ id: '', emails: 'x' }] })
    await expect(
      createExecutorServiceClient(config, { fetcher: odd.fetcher, credentials, now: () => at }).accounts(
        'pritunl',
      ),
    ).rejects.toMatchObject({ code: 'unexpected_answer' })
  })
})

describe('executor readers in the accounts module', () => {
  const client: ExecutorServiceClient = {
    accounts: async (system) => {
      if (system === 'google-play') throw new ReadingUnavailable('O Google Play não está ligado.')
      return [{ id: `${system}-1`, emails: ['ana.lima@example.com'], name: null, login: null, active: true }]
    },
    systems: async () => [],
    order: async () => ({ outcome: 'done', detail: null }),
  }

  it('reads the systems the Colmeia does not read itself through the service, once it is not off', async () => {
    const config = { ...loadAccountsConfig({}), executorMode: 'read' as const }
    const module = createAccountsModule({
      config,
      executors: [],
      executorService: client,
      log: () => undefined,
    })
    expect(module.readings.configured).toEqual([...executorReadSystemIds])
    await module.readings.refresh()
    const view = module.readings.view([])
    expect(view.find((item) => item.id === 'pritunl')).toMatchObject({
      state: 'ok',
      accounts: 1,
      reason: null,
    })
    expect(view.find((item) => item.id === 'google-play')).toMatchObject({
      state: 'off',
      reason: 'O Google Play não está ligado.',
    })
    const off = createAccountsModule({
      config: { ...config, executorMode: 'off' },
      executors: [],
      executorService: client,
    })
    expect(off.readings.configured).toEqual([])
  })
})

describe('why a system is not read', () => {
  const client: ExecutorServiceClient = {
    accounts: async () => [],
    systems: async () => [],
    order: async () => ({ outcome: 'done', detail: null }),
  }

  it('reads PostHog through the service only when the Colmeia has no key of its own', async () => {
    const asked: string[] = []
    const counting: ExecutorServiceClient = {
      ...client,
      accounts: async (system) => {
        asked.push(system)
        return []
      },
    }
    const config = { ...loadAccountsConfig({}), executorMode: 'read' as const }
    const through = createAccountsModule({ config, executors: [], executorService: counting })
    expect(through.readings.configured).toContain('posthog')
    await through.readings.refresh()
    expect(asked).toContain('posthog')
    asked.length = 0
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ results: [] }), { status: 200 }))
    const own = createAccountsModule({
      config: {
        ...loadAccountsConfig({ POSTHOG_HOST: 'https://posthog.example.com', POSTHOG_PERSONAL_API_KEY: 'k' }),
        executorMode: 'read',
      },
      executors: [],
      executorService: counting,
    })
    expect(own.readings.configured.filter((id) => id === 'posthog')).toEqual(['posthog'])
    await own.readings.refresh()
    expect(asked).not.toContain('posthog')
    vi.unstubAllGlobals()
  })

  it('says why each system without a reader is not read', () => {
    const reasonOf = (module: ReturnType<typeof createAccountsModule>, id: string) =>
      module.readings.view([]).find((item) => item.id === id)?.reason
    const off = createAccountsModule({ config: loadAccountsConfig({}), executors: [] })
    expect(reasonOf(off, 'superautor')).toBe('A Colmeia não tem a credencial para ler SuperAutor.')
    expect(reasonOf(off, 'pritunl')).toBe(
      'A Colmeia lê Pritunl pelo serviço de acessos, e essa leitura está desligada.',
    )
    const on = createAccountsModule({
      config: { ...loadAccountsConfig({}), executorMode: 'read' },
      executors: [],
      executorService: client,
    })
    expect(reasonOf(on, 'pritunl')).toBeNull()
    expect(reasonOf(on, 'superautor')).toBe('A Colmeia não tem a credencial para ler SuperAutor.')
  })
})

describe('accounts module with the executor service', () => {
  const services = (systems: ServiceSystem[]): ExecutorServiceClient => ({
    accounts: async () => [],
    systems: async () => systems,
    order: async () => ({ outcome: 'done', detail: null }),
  })
  const base = { ...loadAccountsConfig({}), executorMode: 'on' as const }

  it('marks its own executors as finding the account only when the service is on', () => {
    const hubspot = { ACCESS_REVOKE_SYSTEMS: 'hubspot', HUBSPOT_ACCESS_TOKEN: 'hs' }
    const on = executorsOf(
      loadAccountsConfig({ ...env, ...hubspot, ACCESS_EXECUTOR_MODE: 'on' }),
      peopleOf([]),
    )
    expect(on.map((executor) => [executor.systemId, executor.findsAccount])).toEqual([['hubspot', true]])
    for (const mode of ['read', 'off']) {
      const other = executorsOf(
        loadAccountsConfig({ ...env, ...hubspot, ACCESS_EXECUTOR_MODE: mode }),
        peopleOf([]),
      )
      expect(other.map((executor) => executor.findsAccount)).toEqual([undefined])
    }
  })

  it('loads the systems, keeps the same executor list and tells the listeners', async () => {
    const own = [{ systemId: 'aws', revoke: async () => ({ outcome: 'absent' as const }) }]
    const module = createAccountsModule({
      config: base,
      people: peopleOf([leaver]),
      readers: [],
      executors: own,
      executorService: services([
        system('github', { name: 'GitHub' }),
        { id: 'figma', name: 'Design', grant: false, revoke: true },
        { id: 'cloudflare-login', name: 'Cloudflare login', grant: false, revoke: false },
      ]),
      log: () => undefined,
    })
    const list = module.executors
    expect(list.map((executor) => executor.systemId)).toEqual(['aws'])
    expect(module.executorsReady()).toBe(false)
    const heard: string[][] = []
    module.afterRead(async (systems) => {
      heard.push(systems.map((item) => `${item.id}:${item.name}`))
    })
    const loop = module.start()
    expect(loop).toBeDefined()
    loop?.stop()
    await vi.waitFor(() => expect(heard).toHaveLength(1))
    expect(module.executors).toBe(list)
    expect(list.map((executor) => executor.systemId)).toEqual(['aws', 'github', 'figma'])
    expect(module.executorsReady()).toBe(true)
    expect(heard.at(-1)).toEqual(['github:GitHub', 'figma:Design'])
  })

  it('keeps the last executors and still calls the listeners when the service is down', async () => {
    const logs: string[] = []
    let down = false
    const module = createAccountsModule({
      config: base,
      people: peopleOf([]),
      readers: [],
      executors: [],
      executorService: {
        accounts: async () => [],
        systems: async () => {
          if (down) throw new Error('down')
          return [system('dokploy')]
        },
        order: async () => ({ outcome: 'done', detail: null }),
      },
      log: (message) => logs.push(message),
    })
    const heard: number[] = []
    module.afterRead(async (systems) => {
      heard.push(systems.length)
    })
    await module.refreshExecutors()
    down = true
    module.start()?.stop()
    await vi.waitFor(() => expect(heard).toHaveLength(1))
    expect(module.executors.map((executor) => executor.systemId)).toEqual(['dokploy'])
    expect(logs).toContain('access executor systems failed')
    expect(heard.at(-1)).toBe(0)
  })

  it('only reads and shows the systems in read mode, without ordering anything', async () => {
    const own = [{ systemId: 'aws', revoke: async () => ({ outcome: 'absent' as const }) }]
    let fail = false
    const module = createAccountsModule({
      config: { ...base, executorMode: 'read' },
      people: peopleOf([leaver]),
      readers: [],
      executors: own,
      executorService: {
        accounts: async () => [],
        systems: async () => {
          if (fail)
            throw new ExecutorFailure(
              'identity_refused',
              'O serviço de acessos recusou a identidade da Colmeia.',
            )
          return [system('github', { name: 'GitHub' })]
        },
        order: async () => {
          throw new Error('must not order')
        },
      },
      log: () => undefined,
      now: () => at,
    })
    expect(module.executorsReady()).toBe(true)
    expect(await module.refreshExecutors()).toEqual([])
    expect(module.executors.map((executor) => executor.systemId)).toEqual(['aws'])
    expect(module.executorStatus()).toEqual({
      mode: 'read',
      readAt: at.toISOString(),
      error: null,
      systems: [system('github', { name: 'GitHub' })],
    })
    fail = true
    await expect(module.refreshExecutors()).rejects.toThrow()
    expect(module.executorStatus()).toMatchObject({
      error: 'O serviço de acessos recusou a identidade da Colmeia.',
      systems: [system('github', { name: 'GitHub' })],
    })
  })

  it('reads nothing when the mode is off', async () => {
    const module = createAccountsModule({
      config: loadAccountsConfig({}),
      people: peopleOf([]),
      readers: [],
      executors: [],
      executorService: services([system('github')]),
      log: () => undefined,
    })
    expect(module.start()).toBeUndefined()
    expect(module.executorStatus()).toEqual({ mode: 'off', readAt: null, error: null, systems: [] })
  })

  it('names a known system with its reading label', () => {
    expect(accessSystemOf(system('github', { name: 'github' }))).toEqual({
      id: 'github',
      name: 'GitHub',
      icon: 'github-logo',
    })
    expect(accessSystemOf({ id: 'figma', name: 'Design', grant: true, revoke: true })).toEqual({
      id: 'figma',
      name: 'Design',
      icon: null,
    })
  })
})

describe('executor readers', () => {
  it('reads the e-mail of a SQL console user as its e-mail', async () => {
    const client: ExecutorServiceClient = {
      accounts: async () => [
        { id: 'c1', emails: [], name: null, login: 'sql-console:Pat@Example.com', active: true },
        { id: 'c2', emails: [], name: null, login: 'pipe:1:pat@example.com', active: true },
        { id: 'c3', emails: ['pipe:2:pat@example.com'], name: null, login: null, active: true },
      ],
      systems: async () => [],
      order: async () => ({ outcome: 'done', detail: null }),
    }
    const reader = executorReadersOf(client).find((item) => item.systemId === 'clickhouse')
    const accounts = await reader?.read()
    expect(accounts?.map((item) => item.emails)).toEqual([['pat@example.com'], [], []])
    expect(accounts?.[2]?.login).toBe('pipe:2:pat@example.com')
  })
})
