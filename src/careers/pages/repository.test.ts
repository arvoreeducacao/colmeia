import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { CoreStore } from '../../core/store.js'
import { openTestDatabase, testDatabaseUrl } from '../../db/test-database.js'
import { createTestVault } from '../../security/testing.js'
import { createPostgresPagesRepository } from './postgres.js'
import { createInMemoryPagesRepository, type PagesRepository } from './repository.js'

const author = people.analyst
const at = (minute: number) => new Date(`2026-12-15T12:${String(minute).padStart(2, '0')}:00Z`)

function behaves(name: string, make: () => Promise<PagesRepository>) {
  describe(name, () => {
    it('starts with every page empty', async () => {
      const repository = await make()
      const states = await repository.states()
      expect(states.map((state) => state.page)).toEqual(['careers', 'opening', 'feedback', 'offer', 'invite'])
      expect(states.every((state) => state.latestVersion === null && state.publishedVersion === null)).toBe(
        true,
      )
      expect(await repository.published('careers')).toBeNull()
    })

    it('numbers versions per page and lists the newest first', async () => {
      const repository = await make()
      await repository.addVersion('opening', { html: '<p>1</p>', css: '' }, author, at(1))
      const second = await repository.addVersion('opening', { html: '<p>2</p>', css: 'p{}' }, author, at(2))
      const other = await repository.addVersion('offer', { html: '<p>a</p>', css: '' }, author, at(3))
      expect(second).toMatchObject({ page: 'opening', number: 2, css: 'p{}', createdBy: author })
      expect(other.number).toBe(1)
      expect((await repository.versions('opening')).map((version) => version.number)).toEqual([2, 1])
      const state = (await repository.states()).find((item) => item.page === 'opening')
      expect(state).toMatchObject({
        latestVersion: 2,
        updatedAt: at(2).toISOString(),
        publishedVersion: null,
      })
    })

    it('publishes an existing version and refuses an unknown one', async () => {
      const repository = await make()
      await repository.addVersion('invite', { html: '<p>1</p>', css: '' }, author, at(1))
      await repository.addVersion('invite', { html: '<p>2</p>', css: '' }, author, at(2))
      expect(await repository.publish('invite', 7, author, at(3))).toBeNull()
      expect(await repository.publish('invite', 1, author, at(4))).toMatchObject({
        page: 'invite',
        publishedVersion: 1,
        publishedBy: author,
        publishedAt: at(4).toISOString(),
        latestVersion: 2,
      })
      expect((await repository.published('invite'))?.html).toBe('<p>1</p>')
      await repository.publish('invite', 2, author, at(5))
      expect((await repository.published('invite'))?.html).toBe('<p>2</p>')
    })
  })
}

behaves('in-memory pages repository', async () => createInMemoryPagesRepository())

describe.skipIf(!testDatabaseUrl)('postgres pages repository', () => {
  let close: () => Promise<void>
  let make: () => Promise<PagesRepository>

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    const core = new CoreStore(db.pool, await createTestVault(db.pool))
    await core.upsertPerson({
      id: author,
      name: 'Pessoa Exemplo',
      preferredName: null,
      workEmail: 'pessoa@example.com',
      positionId: null,
      teamId: null,
      leaderId: null,
      status: 'active',
      startDate: null,
      endDate: null,
    })
    make = async () => {
      await db.pool.query('DELETE FROM careers_pages')
      await db.pool.query('DELETE FROM careers_page_versions')
      return createPostgresPagesRepository(db.pool)
    }
  })

  afterAll(async () => {
    await close?.()
  })

  behaves('stored in postgres', () => make())
})
