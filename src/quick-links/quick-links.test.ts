import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createQuickLinksApi } from './api.js'
import { contractOf } from './contract.js'
import { createPostgresQuickLinkStore } from './store.js'

const people = {
  team: '00000000-0000-4000-8000-0000000000a1',
  clt: '00000000-0000-4000-8000-0000000000a2',
  pj: '00000000-0000-4000-8000-0000000000a3',
  unknown: '00000000-0000-4000-8000-0000000000a4',
}
const types = new Map([
  [people.clt, 'CLT'],
  [people.pj, 'Pessoa Jurídica'],
])

const input = {
  place: 'benefits',
  title: 'Benefits guide',
  note: 'All of them',
  url: 'https://docs.example.com/clt',
  contracts: ['clt'],
}

describe('the contract of a person', () => {
  it('reads the names the payroll sheet uses', () => {
    expect(contractOf('CLT - Mensalista')).toBe('clt')
    expect(contractOf('PJ')).toBe('pj')
    expect(contractOf('Estagiário')).toBe('internship')
    expect(contractOf('Outro')).toBeNull()
    expect(contractOf(null)).toBeNull()
  })
})

describe.skipIf(!testDatabaseUrl)('links at hand', () => {
  let db: { pool: Pool; close: () => Promise<void> }

  const as = (personId: string, roles: Viewer['roles'] = ['employee']) => {
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', { personId, roles })
      await next()
    })
    app.route(
      '/',
      createQuickLinksApi({
        store: createPostgresQuickLinkStore(db.pool),
        contracts: { listContractTypes: async () => types },
      }),
    )
    return (method: string, path: string, body?: unknown) =>
      app.request(path, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      })
  }
  const team = () => as(people.team, ['employee', 'people_team'])
  const titlesOf = async (personId: string) => {
    const answer = await (await as(personId)('GET', '/mine')).json()
    return { contract: answer.contract, titles: answer.links.map((link: { title: string }) => link.title) }
  }

  beforeAll(async () => {
    db = await openTestDatabase()
    const core = new CoreStore(db.pool, await createTestVault(db.pool))
    await core.upsertPerson({
      id: people.team,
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
  })

  afterAll(async () => {
    await db?.close()
  })

  it('shows each person the links of their contract, and only the open ones when it is unknown', async () => {
    await team()('POST', '/', input)
    await team()('POST', '/', { ...input, title: 'Contractor guide', contracts: ['pj'] })
    await team()('POST', '/', { ...input, title: 'Family access', contracts: [] })
    expect(await titlesOf(people.clt)).toEqual({
      contract: 'clt',
      titles: ['Benefits guide', 'Family access'],
    })
    expect(await titlesOf(people.pj)).toEqual({
      contract: 'pj',
      titles: ['Contractor guide', 'Family access'],
    })
    expect(await titlesOf(people.unknown)).toEqual({ contract: null, titles: ['Family access'] })
  })

  it('lets the people team change and remove a link', async () => {
    const created = await (await team()('POST', '/', { ...input, title: 'Old' })).json()
    const changed = await team()('PUT', `/${created.id}`, { ...input, title: 'New', place: 'journey' })
    expect(await changed.json()).toMatchObject({ id: created.id, title: 'New', place: 'journey' })
    expect((await team()('DELETE', `/${created.id}`)).status).toBe(200)
    expect((await team()('DELETE', `/${created.id}`)).status).toBe(404)
    expect((await team()('PUT', '/not-an-id', input)).status).toBe(404)
  })

  it('refuses anyone else and any address that is not https', async () => {
    const employee = as(people.clt)
    expect((await employee('GET', '/')).status).toBe(403)
    expect((await employee('POST', '/', input)).status).toBe(403)
    expect((await employee('DELETE', `/${people.clt}`)).status).toBe(403)
    for (const url of ['javascript:alert(1)', 'http://docs.example.com', 'docs.example.com'])
      expect((await team()('POST', '/', { ...input, url })).status).toBe(400)
  })
})
