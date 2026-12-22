import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Role } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createLaunchesModule, type LaunchesModule } from './index.js'

describe.skipIf(!testDatabaseUrl)('agent launches in Configurações', () => {
  let pool: Pool
  let close: () => Promise<void>
  let launches: LaunchesModule

  const app = (roles: Role[]) => {
    const root = new Hono<AuthEnv>()
    root.use('*', async (c, next) => {
      c.set('viewer', { personId: people.peopleTeam, roles })
      await next()
    })
    root.route('/launches', launches.routes)
    return root
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const core = new CoreStore(pool, await createTestVault(pool))
    await core.upsertPerson({
      id: people.peopleTeam,
      name: 'Lia',
      preferredName: null,
      workEmail: 'lia@example.com',
      positionId: null,
      teamId: null,
      leaderId: null,
      status: 'active',
      startDate: '2026-01-05',
      endDate: null,
    })
    launches = createLaunchesModule({ pool })
  })

  afterAll(async () => {
    await close()
  })

  it('starts with every agent off but the direct messages in the climate, which waits for the climate reading', async () => {
    const response = await app(['people_team']).request('/launches')
    expect(
      (await response.json()).launches.map((item: { key: string; enabled: boolean }) => [
        item.key,
        item.enabled,
      ]),
    ).toEqual([
      ['one_on_one_nudges', false],
      ['feedback_confirmation', true],
      ['peer_feedback', false],
      ['weekly_checkin', false],
      ['climate_signals', false],
      ['slack_direct_climate', true],
    ])
  })

  it('lets only Gente switch an agent on, and records who did it', async () => {
    const denied = await app(['employee']).request('/launches/weekly_checkin', {
      method: 'PUT',
      body: JSON.stringify({ enabled: true }),
    })
    expect(denied.status).toBe(403)
    const response = await app(['people_team']).request('/launches/weekly_checkin', {
      method: 'PUT',
      body: JSON.stringify({ enabled: true }),
    })
    expect(response.status).toBe(200)
    const launch = await launches.store.get('weekly_checkin')
    expect(launch).toMatchObject({ enabled: true, changedBy: people.peopleTeam })
    const wrong = await app(['people_team']).request('/launches/everything', {
      method: 'PUT',
      body: JSON.stringify({ enabled: true }),
    })
    expect(wrong.status).toBe(400)
  })
})
