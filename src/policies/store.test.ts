import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createPostgresPolicyStore } from './store.js'

describe.skipIf(!testDatabaseUrl)('policies in Postgres', () => {
  let db: { pool: Pool; close: () => Promise<void> }

  beforeAll(async () => {
    db = await openTestDatabase()
  })

  afterAll(async () => {
    await db.close()
  })

  it('creates a policy and gives a taken slug a short suffix', async () => {
    const store = createPostgresPolicyStore(db.pool)
    const first = await store.create('beneficios', null)
    expect(first.slug).toBe('beneficios')
    const second = await store.create('beneficios', null)
    expect(second.slug).toBe(`beneficios-${second.id.slice(0, 6)}`)
    expect((await store.list()).map((policy) => policy.slug).sort()).toEqual([first.slug, second.slug].sort())
  })
})
