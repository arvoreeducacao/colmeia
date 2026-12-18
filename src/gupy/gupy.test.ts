import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import type { Role } from '../core/types.js'
import { createGupyClient, GupyError, loadGupyConfig } from './client.js'
import { createFakeGupy, type FakeGupyData, MemoryGupyStore, makeApplication, makeJob } from './fakes.js'
import { runImport } from './importer.js'
import { createGupyRoutes } from './routes.js'
import { GupyService, GupyServiceError } from './service.js'

const data = (): FakeGupyData => ({
  jobs: [makeJob(1), makeJob(2), makeJob(3)],
  applications: {
    1: [makeApplication(11), makeApplication(12), makeApplication(13)],
    2: [],
    3: [
      makeApplication(31, {
        candidate: null,
        manualCandidate: { id: 5, name: 'Bia', email: 'bia@example.com' },
      }),
    ],
  },
})

const noWait = { sleep: async () => undefined, requestDelayMs: 0 }

function setup(source = data()) {
  const gupy = createFakeGupy(source)
  const client = createGupyClient({ token: 'test-token', fetch: gupy.fetch, ...noWait })
  return { gupy, client, store: new MemoryGupyStore() }
}

describe('gupy config', () => {
  it('is off without a token', () => {
    expect(loadGupyConfig({})).toBeNull()
    expect(loadGupyConfig({ GUPY_API_TOKEN: '  ' })).toBeNull()
    expect(loadGupyConfig({ GUPY_API_TOKEN: 'abc' })?.token).toBe('abc')
  })
})

describe('gupy client', () => {
  it('sends the bearer token and reads a page', async () => {
    const { client } = setup()
    const page = await client.listJobs(1)
    expect(page.totalPages).toBe(2)
    expect(page.results.map((job) => job.id)).toEqual([1, 2])
  })

  it('retries after a 429 and gives up after the limit', async () => {
    const { gupy, client } = setup()
    gupy.rateLimit.set('/api/v1/jobs?page=1', 2)
    expect((await client.listJobs(1)).results).toHaveLength(2)
    expect(gupy.calls.filter((call) => call === '/api/v1/jobs?page=1')).toHaveLength(3)

    gupy.rateLimit.set('/api/v1/jobs?page=2', 100)
    const limited = createGupyClient({ token: 'test-token', fetch: gupy.fetch, maxRetries: 2, ...noWait })
    await expect(limited.listJobs(2)).rejects.toMatchObject({ code: 'rate_limited' })
  })

  it('rejects a wrong token and a response of the wrong shape', async () => {
    const wrong = createGupyClient({ token: 'nope', fetch: createFakeGupy(data()).fetch, ...noWait })
    await expect(wrong.listJobs(1)).rejects.toBeInstanceOf(GupyError)
    const broken = createGupyClient({
      token: 'test-token',
      fetch: (async () => Response.json({ results: 'x' })) as unknown as typeof fetch,
      ...noWait,
    })
    await expect(broken.listJobs(1)).rejects.toMatchObject({ code: 'invalid_response' })
  })
})

describe('gupy importer', () => {
  it('pages every job and every application and keeps only the minimal candidate data', async () => {
    const { client, store } = setup()
    const outcome = await runImport({ client, store, log: () => undefined })
    expect(outcome).toEqual({ jobs: 3, applications: 4, failedJobs: 0, status: 'completed' })
    expect(store.jobs.size).toBe(3)
    expect(store.applications.get(11)).toEqual({
      id: 11,
      jobId: 1,
      candidateId: 110,
      candidateName: 'Ana Example',
      candidateEmail: 'ana11@example.com',
      currentStep: 'Interview',
      status: 'in_process',
      score: 7.5,
      createdAt: '2026-02-01T10:00:00.000Z',
      updatedAt: '2026-02-02T10:00:00.000Z',
      endedAt: null,
    })
    expect(store.applications.get(31)?.candidateEmail).toBe('bia@example.com')
    expect(JSON.stringify([...store.applications.values()])).not.toMatch(
      /000\.000|birthdate|1990|Somewhere|free text/,
    )
  })

  it('is idempotent and picks up changes on a second run', async () => {
    const source = data()
    const { client, store } = setup(source)
    await runImport({ client, store, log: () => undefined })
    source.applications[1] = [
      makeApplication(11, { status: 'hired', endedAt: '2026-03-01T10:00:00.000Z' }),
      makeApplication(12),
      makeApplication(13),
      makeApplication(14),
    ]
    await runImport({ client, store, log: () => undefined })
    expect(store.jobs.size).toBe(3)
    expect(store.applications.size).toBe(5)
    expect(store.applications.get(11)).toMatchObject({ status: 'hired', endedAt: '2026-03-01T10:00:00.000Z' })
  })

  it('resumes after the last job an interrupted run finished', async () => {
    const { client, store } = setup()
    const outcome = await runImport({ client, store, log: () => undefined, resumeAfterJobId: 1 })
    expect(outcome.jobs).toBe(3)
    expect([...store.applications.values()].some((item) => item.jobId === 1)).toBe(false)
    expect([...store.applications.values()].some((item) => item.jobId === 3)).toBe(true)
  })

  it('keeps going when one job fails and reports a partial run', async () => {
    const { gupy, store } = setup()
    gupy.rateLimit.set('/api/v1/jobs/2/applications?page=1', 100)
    const client = createGupyClient({ token: 'test-token', fetch: gupy.fetch, maxRetries: 1, ...noWait })
    const logs: string[] = []
    const outcome = await runImport({ client, store, log: (message) => logs.push(message) })
    expect(outcome).toMatchObject({ jobs: 3, applications: 4, failedJobs: 1, status: 'partial' })
    expect(logs[0]).toContain('job 2 failed')
  })
})

describe('gupy service', () => {
  const serviceOf = (store: MemoryGupyStore, gupy = createFakeGupy(data())) =>
    new GupyService({
      store,
      config: { token: 'test-token', baseUrl: 'https://api.gupy.io/api/v1' },
      client: createGupyClient({ token: 'test-token', fetch: gupy.fetch, ...noWait }),
      log: () => undefined,
    })

  it('is off without a token', async () => {
    const service = new GupyService({ store: new MemoryGupyStore(), config: null })
    expect(service.enabled).toBe(false)
    await expect(service.start(null)).rejects.toMatchObject({ code: 'off' })
    expect(await service.summary()).toMatchObject({ enabled: false, jobs: 0, lastImport: null })
    service.schedule()
    service.stop()
  })

  it('runs in the background, counts and refuses a second run while one is open', async () => {
    const store = new MemoryGupyStore()
    const service = serviceOf(store)
    const run = await service.start('person-1')
    expect(run.status).toBe('running')
    await expect(service.start('person-1')).rejects.toBeInstanceOf(GupyServiceError)
    await service.idle()
    expect(await service.summary()).toMatchObject({
      enabled: true,
      jobs: 3,
      applications: 4,
      candidates: 4,
      lastImport: { status: 'completed', jobs: 3, applications: 4, failedJobs: 0 },
    })
  })

  it('records a failed run when the job list fails', async () => {
    const store = new MemoryGupyStore()
    const service = new GupyService({
      store,
      config: { token: 'x', baseUrl: 'https://api.gupy.io/api/v1' },
      client: createGupyClient({ token: 'wrong', fetch: createFakeGupy(data()).fetch, ...noWait }),
      log: () => undefined,
    })
    await service.start(null)
    await service.idle()
    expect(store.runs[0]).toMatchObject({ status: 'failed' })
  })

  it('does not start a scheduled run when one started in the last day', async () => {
    const store = new MemoryGupyStore()
    const service = serviceOf(store)
    await service.start(null)
    await service.idle()
    const before = store.runs.length
    service.schedule(1_000_000)
    await new Promise((resolve) => setTimeout(resolve, 20))
    service.stop()
    expect(store.runs.length).toBe(before)
  })

  it('starts a scheduled run again when the last one did not finish', async () => {
    const store = new MemoryGupyStore()
    const service = serviceOf(store)
    const run = await store.begin(null)
    if (run) await store.finish(run.id, 'failed', 'interrupted')
    service.schedule(1_000_000)
    await new Promise((resolve) => setTimeout(resolve, 20))
    await service.idle()
    service.stop()
    expect(store.runs).toHaveLength(2)
    expect(store.runs[1]).toMatchObject({ status: 'completed' })
  })

  it('continues an interrupted run from its last finished job', async () => {
    const store = new MemoryGupyStore()
    const service = serviceOf(store)
    const interrupted = await store.begin(null)
    if (interrupted) {
      await store.progress(interrupted.id, { jobs: 3, applications: 1, failedJobs: 0, lastJobId: 1 })
      await store.finish(interrupted.id, 'failed', 'interrupted')
    }
    await service.start(null)
    await service.idle()
    expect([...store.applications.values()].some((item) => item.jobId === 1)).toBe(false)
    expect(store.runs[1]).toMatchObject({ status: 'completed' })
    expect(await store.resumePoint()).toBeNull()
  })

  it('starts a scheduled run when there is none yet', async () => {
    const store = new MemoryGupyStore()
    const service = serviceOf(store)
    service.schedule(1_000_000)
    await new Promise((resolve) => setTimeout(resolve, 20))
    await service.idle()
    service.stop()
    expect(store.runs).toHaveLength(1)
  })
})

describe('gupy routes', () => {
  function apiAs(roles: Role[], service: GupyService) {
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', { personId: '00000000-0000-4000-8000-000000000006', roles })
      await next()
    })
    app.route('/', createGupyRoutes(service))
    return app
  }
  const on = () => {
    const store = new MemoryGupyStore()
    const service = new GupyService({
      store,
      config: { token: 'test-token', baseUrl: 'https://api.gupy.io/api/v1' },
      client: createGupyClient({ token: 'test-token', fetch: createFakeGupy(data()).fetch, ...noWait }),
      log: () => undefined,
    })
    return { store, service }
  }

  it('lets only admins start the import', async () => {
    const { service } = on()
    expect((await apiAs(['employee'], service).request('/import', { method: 'POST' })).status).toBe(403)
    expect((await apiAs(['people_team'], service).request('/import', { method: 'POST' })).status).toBe(403)
    const response = await apiAs(['admin'], service).request('/import', { method: 'POST' })
    expect(response.status).toBe(202)
    expect(((await response.json()) as { run: { status: string } }).run.status).toBe('running')
    await service.idle()
  })

  it('answers 409 while a run is open and 503 when off', async () => {
    const { service } = on()
    const app = apiAs(['admin'], service)
    await app.request('/import', { method: 'POST' })
    expect((await app.request('/import', { method: 'POST' })).status).toBe(409)
    await service.idle()
    const off = new GupyService({ store: new MemoryGupyStore(), config: null })
    expect((await apiAs(['admin'], off).request('/import', { method: 'POST' })).status).toBe(503)
  })

  it('shows the counts to the people team and not to employees', async () => {
    const { service } = on()
    await apiAs(['admin'], service).request('/import', { method: 'POST' })
    await service.idle()
    expect((await apiAs(['employee'], service).request('/')).status).toBe(403)
    const response = await apiAs(['people_team'], service).request('/')
    expect(await response.json()).toMatchObject({ enabled: true, jobs: 3, applications: 4 })
  })
})
