import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import type { FieldVault } from '../security/vault.js'
import { createGupyClient } from './client.js'
import { createFakeGupy, type FakeGupyData, makeApplication, makeJob } from './fakes.js'
import { createGupyHiringPace, createGupyHistory, createGupyOpeningHistory } from './history.js'
import { runImport } from './importer.js'
import { candidateSubject, createPostgresGupyStore } from './store.js'

describe.skipIf(!testDatabaseUrl)('gupy history on PostgreSQL', () => {
  let pool: Pool
  let vault: FieldVault
  let close: () => Promise<void>

  const load = (source: FakeGupyData, now?: () => number) =>
    runImport({
      client: createGupyClient({
        token: 'test-token',
        fetch: createFakeGupy(source).fetch,
        sleep: async () => undefined,
        requestDelayMs: 0,
      }),
      store: createPostgresGupyStore(pool, vault),
      now,
      log: () => undefined,
    })

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    vault = await createTestVault(pool)
  }, 60_000)

  afterAll(async () => {
    await close()
  })

  it('upserts by Gupy id so a second run changes nothing but the values', async () => {
    const store = createPostgresGupyStore(pool, vault)
    const source = {
      jobs: [makeJob(1), makeJob(2), makeJob(3)],
      applications: { 1: [makeApplication(11), makeApplication(12), makeApplication(13)], 2: [], 3: [] },
    }
    const gupy = createFakeGupy(source)
    const client = createGupyClient({
      token: 'test-token',
      fetch: gupy.fetch,
      sleep: async () => undefined,
      requestDelayMs: 0,
    })
    const first = await runImport({ client, store, log: () => undefined })
    source.applications[1] = [
      makeApplication(11, { status: 'hired' }),
      makeApplication(12),
      makeApplication(13),
    ]
    const second = await runImport({ client, store, log: () => undefined })
    expect(first).toMatchObject({ jobs: 3, applications: 3 })
    expect(second).toMatchObject({ jobs: 3, applications: 3 })
    expect(await store.summary()).toMatchObject({ jobs: 3, applications: 3, candidates: 3 })
    const { rows } = await pool.query<{ status: string; candidate_email: string }>(
      'SELECT status, candidate_email FROM gupy_applications WHERE id = 11',
    )
    expect(rows[0]).toEqual({ status: 'hired', candidate_email: 'ana11@example.com' })
  })

  it('opens one run at a time', async () => {
    const store = createPostgresGupyStore(pool, vault)
    const run = await store.begin(null, 60_000)
    expect(run?.status).toBe('running')
    expect(await store.begin(null, 60_000)).toBeNull()
    await store.finish(run?.id ?? '', 'completed')
    expect((await store.summary()).lastImport?.status).toBe('completed')
    expect(await store.begin(null, 60_000)).not.toBeNull()
    expect(await store.lastFinishedStartAt()).toBeInstanceOf(Date)
  })

  it('lets a new run start when the open one stopped beating', async () => {
    await pool.query("UPDATE gupy_imports SET status = 'failed' WHERE status = 'running'")
    const store = createPostgresGupyStore(pool, vault)
    const run = await store.begin(null, 60_000)
    expect(await store.begin(null, 60_000)).toBeNull()
    await pool.query("UPDATE gupy_imports SET heartbeat_at = now() - interval '2 minutes' WHERE id = $1", [
      run?.id,
    ])
    expect(await store.begin(null, 60_000)).not.toBeNull()
    await pool.query("UPDATE gupy_imports SET status = 'failed' WHERE status = 'running'")
  })

  it('keeps a run open while it reports progress', async () => {
    await pool.query("UPDATE gupy_imports SET status = 'failed' WHERE status = 'running'")
    const store = createPostgresGupyStore(pool, vault)
    const run = await store.begin(null, 60_000)
    await pool.query(
      "UPDATE gupy_imports SET started_at = now() - interval '2 hours', heartbeat_at = now() - interval '2 minutes' WHERE id = $1",
      [run?.id],
    )
    await store.progress(run?.id ?? '', { jobs: 1, applications: 2, failedJobs: 0 })
    expect(await store.begin(null, 60_000)).toBeNull()
    await store.finish(run?.id ?? '', 'completed')
  })
  describe('history', () => {
    const reader = { personId: '00000000-0000-4000-8000-000000000006', purpose: 'hiring_history' }
    const person = (id: number, name: string, extra: Record<string, unknown> = {}) => {
      const base = makeApplication(id, extra)
      return { ...base, candidate: { ...base.candidate, name, email: `p${id}@example.com` } }
    }
    const rejected = { status: 'reproved', disapprovalReason: 'insufficient_knowledge' }
    const same = person(203, 'Otávio', { status: 'reproved', createdAt: '2025-06-01T10:00:00.000Z' })

    beforeAll(async () => {
      await load(
        {
          jobs: [
            makeJob(20, {
              name: 'Analista de Implantação Pleno',
              description: '<p>Ajude escolas</p>',
              responsibilities: '<p>- Treinar</p>',
              publishedAt: '2026-03-02T10:00:00.000Z',
              closedAt: '2026-05-02T10:00:00.000Z',
            }),
            makeJob(21, { name: 'SDR', description: '<p>Vender</p>' }),
            makeJob(22, { name: 'Banco de Talentos', type: 'vacancy_type_talent_pool', description: 'x' }),
          ],
          applications: {
            20: [
              person(201, 'Otávio', {
                ...rejected,
                disapprovalReasonNotes: 'Call (11) 98765-4321 again',
              }),
              person(202, 'Marina', { status: 'hired', currentStep: { name: 'Offer' } }),
              ...[204, 205, 206, 207].map((id) => person(id, 'Caio', rejected)),
            ],
            21: [
              { ...same, candidate: { ...same.candidate, id: 2010 } },
              person(208, 'Marina', { createdAt: '2020-06-01T10:00:00.000Z', status: 'give_up' }),
              {
                ...makeApplication(209),
                candidate: null,
                manualCandidate: { id: 2010, name: 'Bia', email: 'bia@example.com' },
              },
            ],
          },
        },
        () => Date.parse('2026-12-22T00:00:00.000Z'),
      )
    }, 60_000)

    it('lists past openings with counts and the most common reason', async () => {
      const jobs = await createGupyHistory(pool, vault).jobs()
      expect(jobs.find((job) => job.id === 20)).toEqual({
        id: 20,
        name: 'Analista de Implantação Pleno',
        area: 'Teaching',
        type: 'vacancy_type_effective',
        status: 'published',
        startedAt: '2026-03-02T10:00:00.000Z',
        closedAt: '2026-05-02T10:00:00.000Z',
        applications: 6,
        hired: 1,
        topReason: 'insufficient_knowledge',
      })
      expect(jobs.find((job) => job.id === 22)).toMatchObject({ applications: 0, hired: 0, topReason: null })
    })

    it('opens one opening with its text, reasons and steps', async () => {
      const history = createGupyHistory(pool, vault)
      expect(await history.job(20)).toMatchObject({
        text: { description: 'Ajude escolas', responsibilities: '- Treinar', prerequisites: null },
        reasons: [{ reason: 'insufficient_knowledge', count: 5 }],
        steps: [
          { step: 'Interview', count: 5 },
          { step: 'Offer', count: 1 },
        ],
      })
      expect(await history.job(999)).toBeNull()
    })

    it('finds people of an opening without accents, by result and with who joined first', async () => {
      const history = createGupyHistory(pool, vault)
      const everyone = await history.jobPeople(20, { page: 1 })
      expect(everyone.total).toBe(6)
      expect(everyone.people[0]).toMatchObject({ name: 'Marina Example', status: 'hired', hasResume: true })
      expect((await history.jobPeople(20, { query: 'OTAVIO exam', page: 1 })).people).toHaveLength(1)
      expect((await history.jobPeople(20, { result: 'reproved', page: 1 })).total).toBe(5)
      expect((await history.jobPeople(20, { query: '100%', page: 1 })).total).toBe(0)
    })

    it('finds each person once across openings, by the newest application', async () => {
      const history = createGupyHistory(pool, vault)
      const found = await history.people('otavio', 1)
      expect(found.people.map((item) => [item.applicationId, item.jobName])).toEqual([
        [201, 'Analista de Implantação Pleno'],
      ])
      expect((await history.people('marina', 1)).people.map((item) => item.hasResume)).toEqual([true, false])
      expect(await history.people('  ', 1)).toMatchObject({ total: 0, people: [] })
    })

    it('stores the resume and the notes sealed, and records each read', async () => {
      const { rows } = await pool.query<{ content: Buffer }>(
        'SELECT content FROM gupy_resumes WHERE candidate_gupy_id = 2010',
      )
      expect(rows[0]?.content.toString('latin1')).not.toContain('Reading teacher')
      const history = createGupyHistory(pool, vault)
      const file = await history.file(reader, 201)
      expect(file?.resume?.experience[0]?.role).toBe('Reading teacher')
      expect(file?.missing).toBeNull()
      expect(file?.applications.map((item) => [item.applicationId, item.notes])).toEqual([
        [201, 'Call [removido] again'],
        [203, null],
      ])
      const audit = await pool.query<{ field: string; purpose: string; viewer_id: string }>(
        'SELECT field, purpose, viewer_id FROM read_audit WHERE subject_id = $1 ORDER BY field',
        [candidateSubject(2010).id],
      )
      expect(audit.rows).toEqual([
        { field: 'gupy_rejection_notes', purpose: 'hiring_history', viewer_id: reader.personId },
        { field: 'gupy_resume', purpose: 'hiring_history', viewer_id: reader.personId },
      ])
    })

    it('says why there is no resume and never shows one of another person', async () => {
      const history = createGupyHistory(pool, vault)
      const manual = await history.file(reader, 209)
      expect(manual).toMatchObject({ name: 'Bia', resume: null, missing: 'manual' })
      expect(manual?.applications).toHaveLength(1)
      expect(await history.file(reader, 208)).toMatchObject({ resume: null, missing: 'outside_window' })
      expect(await history.file(reader, 999)).toBeNull()
    })

    it('counts what came in and why the rest did not', async () => {
      const { resumes, jobsWithText } = await createPostgresGupyStore(pool, vault).summary()
      expect(jobsWithText).toBe(3)
      expect(resumes).toMatchObject({ blank: 0, outsideWindow: 1, manual: 1 })
    })

    it('removes a resume two years after the last application', async () => {
      const store = createPostgresGupyStore(pool, vault)
      const before = (await store.summary()).resumes.stored
      expect(await store.purgeResumes(new Date('2024-12-22T00:00:00.000Z'))).toBe(0)
      expect((await store.summary()).resumes.stored).toBe(before)
      expect(await store.purgeResumes(new Date('2030-01-01T00:00:00.000Z'))).toBe(before)
    })

    it('gives the writer texts and grouped reasons, with no person in them', async () => {
      const source = createGupyOpeningHistory(pool)
      const openings = await source.openings()
      expect(openings.map((opening) => opening.id)).toContain('gupy:20')
      expect(openings.map((opening) => opening.id)).not.toContain('gupy:22')
      expect(await source.descriptions(['gupy:20', 'other'])).toEqual([
        {
          id: 'gupy:20',
          title: 'Analista de Implantação Pleno',
          teamName: 'Teaching',
          description: 'Ajude escolas\n\n- Treinar',
          source: 'gupy',
        },
      ])
      expect(await source.rejectionReasons(['gupy:20'])).toEqual([
        { reason: 'insufficient_knowledge', count: 5 },
      ])
      expect(await source.rejectionReasons(['gupy:21'])).toEqual([])
    })
  })

  it('times only the openings that closed filled, and the replies to who was turned down', async () => {
    const closed = (id: number, extra: Record<string, unknown> = {}) =>
      makeJob(id, {
        status: 'closed',
        workplaceType: 'hybrid',
        publishedAt: '2025-03-01T00:00:00.000Z',
        closedAt: '2025-03-31T00:00:00.000Z',
        ...extra,
      })
    const hired = (id: number) => makeApplication(id, { status: 'hired' })
    await load({
      jobs: [
        closed(900, { lastFreezeDate: '2025-03-10T00:00:00.000Z' }),
        closed(901, { lastFreezeDate: '2025-04-10T00:00:00.000Z' }),
        closed(902),
        closed(903, { type: 'vacancy_type_talent_pool' }),
        closed(904, { status: 'canceled' }),
        closed(905, { closedAt: '2025-03-30T00:00:00.000Z' }),
      ],
      applications: {
        900: [
          hired(9001),
          makeApplication(9002, { status: 'reproved', endedAt: '2025-01-01T00:00:00.000Z' }),
          makeApplication(9003, {
            status: 'reproved',
            createdAt: '2025-03-01T00:00:00.000Z',
            endedAt: '2025-03-13T00:00:00.000Z',
          }),
        ],
        901: [hired(9011)],
        902: [makeApplication(9021, { status: 'give_up' })],
        903: [hired(9031)],
        904: [hired(9041)],
        905: [
          makeApplication(9051, {
            status: 'reproved',
            disapprovalReason: 'fulfilled_vacancy',
            createdAt: '2025-03-01T00:00:00.000Z',
            endedAt: '2025-03-13T00:00:00.000Z',
          }),
        ],
      },
    })
    const pace = await createGupyHiringPace(pool)()
    expect(pace.openings.filter((opening) => Number(opening.id) >= 900)).toEqual([
      expect.objectContaining({ id: '901', paused: false }),
      {
        id: '900',
        title: 'Job 900',
        area: 'Teaching',
        seniority: 'Teacher',
        workplace: 'hybrid',
        openedAt: '2025-03-01T00:00:00.000Z',
        closedAt: '2025-03-31T00:00:00.000Z',
        paused: true,
      },
      expect.objectContaining({ id: '905' }),
    ])
    expect(pace.replies).toEqual({ applications: 2, medianDays: 12, slowDays: 12 })
  })
})
