import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { payViewSchema } from '../profile/pay.js'
import { personalSchema } from '../profile/personal.js'
import { profileSchema } from '../profile/profile.js'
import { ReadAudit } from '../security/audit.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from './app.js'

const NOW_MS = 1_800_000_000_000

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
  roleGrants: {},
}

const person = (id: string, name: string, leaderId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: null,
  endDate: null,
})

describe.skipIf(!testDatabaseUrl)('the person page reads sealed fields through core', () => {
  let app: ReturnType<typeof createApp>
  let audit: ReadAudit
  let close: () => Promise<void>
  const cookies = new Map<string, string>()

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    const core = new CoreStore(db.pool, await createTestVault(db.pool))
    const sessions = new SessionStore(db.pool, () => NOW_MS)
    audit = new ReadAudit(db.pool)
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.manager, 'Carla', people.ceo))
    await core.upsertPerson(person(people.analyst, 'Davi', people.manager))
    await core.writeField(people.analyst, 'phone', '+55 21 98888-7777')
    await core.writeField(people.analyst, 'salary', '7500.00')
    for (const id of [people.analyst, people.manager]) {
      cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
    }
    app = createApp({ config, core, sessions, now: () => NOW_MS })
  })

  afterAll(async () => {
    await close()
  })

  const profileOf = async (as: string, id: string) => {
    const response = await app.request(`/api/profile/people/${id}`, {
      headers: { cookie: cookies.get(as) ?? '' },
    })
    expect(response.status).toBe(200)
    return profileSchema.parse(await response.json())
  }

  const get = async (as: string, path: string) => {
    const response = await app.request(`/api/profile/people/${path}`, {
      headers: { cookie: cookies.get(as) ?? '' },
    })
    return { status: response.status, body: response.status === 200 ? await response.json() : null }
  }

  it('shows the person their own phone and salary and records each read', async () => {
    const profile = await profileOf(people.analyst, people.analyst)
    expect(profile.readable).toEqual(['personal', 'pay', 'self_declared'])
    expect(await audit.listForSubject({ kind: 'person', id: people.analyst })).toEqual([])
    const personal = personalSchema.parse((await get(people.analyst, `${people.analyst}/personal`)).body)
    expect(personal.fields.filter((entry) => entry.value !== null)).toEqual([
      { field: 'phone', value: '+55 21 98888-7777', changedAt: null },
    ])
    const pay = payViewSchema.parse((await get(people.analyst, `${people.analyst}/pay`)).body)
    expect(pay).toMatchObject({ canRecord: false, current: { amount: '7500.00' } })
    const rows = await audit.listForSubject({ kind: 'person', id: people.analyst })
    expect(rows.map((row) => [row.viewerId, row.field, row.purpose]).sort()).toEqual([
      [people.analyst, 'phone', 'person_page'],
      [people.analyst, 'salary', 'person_page'],
    ])
  })

  it('shows the leader no personal or pay data and records what they tried', async () => {
    const profile = await profileOf(people.manager, people.analyst)
    expect(profile.readable).toEqual([])
    for (const part of ['personal', 'pay', 'self-declaration']) {
      expect((await get(people.manager, `${people.analyst}/${part}`)).status).toBe(403)
    }
    const rows = await audit.listForSubject({ kind: 'person', id: people.analyst })
    const tried = rows.filter((row) => row.viewerId === people.manager)
    expect(tried.length).toBeGreaterThan(0)
    expect(tried.every((row) => !row.allowed)).toBe(true)
  })
})
