import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createGupyClient } from './client.js'
import { createFakeGupy, makeApplication, makeJob } from './fakes.js'
import { runImport } from './importer.js'
import { createPostgresGupyStore } from './store.js'

describe.skipIf(!testDatabaseUrl)('gupy history on PostgreSQL', () => {
  let pool: Pool
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
  })

  afterAll(async () => {
    await close()
  })

  it('upserts by Gupy id so a second run changes nothing but the values', async () => {
    const store = createPostgresGupyStore(pool)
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
    const store = createPostgresGupyStore(pool)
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
    const store = createPostgresGupyStore(pool)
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
    const store = createPostgresGupyStore(pool)
    const run = await store.begin(null, 60_000)
    await pool.query(
      "UPDATE gupy_imports SET started_at = now() - interval '2 hours', heartbeat_at = now() - interval '2 minutes' WHERE id = $1",
      [run?.id],
    )
    await store.progress(run?.id ?? '', { jobs: 1, applications: 2, failedJobs: 0 })
    expect(await store.begin(null, 60_000)).toBeNull()
    await store.finish(run?.id ?? '', 'completed')
  })
})
