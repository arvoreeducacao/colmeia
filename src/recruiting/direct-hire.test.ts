import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createRecruitingHires } from './hires.js'
import { createFakeMessenger } from './ports.js'
import { RecruitingStore } from './store.js'

describe.skipIf(!testDatabaseUrl)('a direct hire', () => {
  let pool: Pool
  let close: () => Promise<void>
  let store: RecruitingStore

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    for (const [id, name] of [
      [people.manager, 'Marcos'],
      [people.peopleTeam, 'Luana'],
    ] as const) {
      await core.upsertPerson({
        id,
        name,
        preferredName: null,
        workEmail: `${name.toLowerCase()}@example.com`,
        positionId: null,
        teamId: null,
        leaderId: null,
        status: 'active',
        startDate: null,
        endDate: null,
      })
    }
    store = new RecruitingStore(pool, vault)
  })

  afterAll(async () => {
    await close()
  })

  it('becomes a hired application that the admission reads, out of the openings list', async () => {
    const { applicationId } = await store.createDirectHire({
      name: 'Bianca Prado',
      email: 'bianca@example.org',
      phone: '+55 11 98888-7777',
      title: 'Analista de Dados',
      contract: 'pj',
      positionId: null,
      startDate: '2027-04-05',
      teamId: null,
      teamName: null,
      hiringManagerId: people.manager,
      requestedBy: people.peopleTeam,
    })
    const hires = createRecruitingHires({ store, messenger: createFakeMessenger() })
    expect(await hires.hire(applicationId)).toMatchObject({
      applicationId,
      candidateName: 'Bianca Prado',
      email: 'bianca@example.org',
      phone: '+55 11 98888-7777',
      openingTitle: 'Analista de Dados',
      contract: 'pj',
      startDate: '2027-04-05',
      hiringManagerId: people.manager,
      requestedBy: people.peopleTeam,
    })
    expect(await store.listOpenings()).toEqual([])
  })
})
