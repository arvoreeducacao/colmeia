import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { CoreStore } from '../../core/store.js'
import type { Pool } from '../../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../../db/test-database.js'
import { createTestVault } from '../../security/testing.js'
import { PostgresSlackConnectionStore } from './store.js'

describe.skipIf(!testDatabaseUrl)('slack connections table', () => {
  let pool: Pool
  let close: () => Promise<void>
  let store: PostgresSlackConnectionStore

  const connection = (personId: string, tokenCipher: string) => ({
    personId,
    slackUserId: 'U1',
    slackTeamId: 'T1',
    scopes: 'im:history im:read',
    tokenCipher,
  })

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const core = new CoreStore(pool, await createTestVault(pool))
    for (const [id, email] of [
      [people.analyst, 'ana@example.com'],
      [people.peer, 'bruno@example.com'],
    ] as const)
      await core.upsertPerson({
        id,
        name: email,
        preferredName: null,
        workEmail: email,
        positionId: null,
        teamId: null,
        leaderId: null,
        status: 'active',
        startDate: '2026-01-05',
        endDate: null,
      })
    store = new PostgresSlackConnectionStore(pool)
  })

  afterAll(async () => {
    await close()
  })

  it('keeps one active row per person and keeps the revoked ones without a token', async () => {
    await store.replace(connection(people.analyst, 'sealed-1'))
    await store.replace(connection(people.analyst, 'sealed-2'))
    await store.replace(connection(people.peer, 'sealed-3'))
    expect(await store.sealedToken(people.analyst)).toBe('sealed-2')
    expect(await store.active(people.analyst)).toMatchObject({
      slackUserId: 'U1',
      scopes: ['im:history', 'im:read'],
    })
    const { rows } = await pool.query<{ revoked_at: Date | null; token_cipher: string | null }>(
      'SELECT revoked_at, token_cipher FROM slack_connections WHERE person_id = $1 ORDER BY connected_at',
      [people.analyst],
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ token_cipher: null })
    expect(rows[0]?.revoked_at).toBeInstanceOf(Date)
    expect(rows[1]).toMatchObject({ revoked_at: null, token_cipher: 'sealed-2' })
    expect((await store.listSealed()).map((row) => row.tokenCipher).sort()).toEqual(['sealed-2', 'sealed-3'])
    expect((await store.listSealed()).map((row) => row.slackUserId)).toEqual(['U1', 'U1'])
  })

  it('revokes by wiping the token', async () => {
    expect(await store.revoke(people.peer)).toBe(true)
    expect(await store.revoke(people.peer)).toBe(false)
    expect(await store.active(people.peer)).toBeUndefined()
    expect(await store.sealedToken(people.peer)).toBeUndefined()
  })

  it('refuses a live row without a token', async () => {
    await expect(
      pool.query(
        `INSERT INTO slack_connections (id, person_id, slack_user_id, slack_team_id, scopes)
         VALUES (gen_random_uuid(), $1, 'U2', 'T1', 'im:read')`,
        [people.peer],
      ),
    ).rejects.toThrow()
  })
})
