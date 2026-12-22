import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ReadAudit } from '../security/audit.js'
import { createTestVault } from '../security/testing.js'
import { FieldReadDenied, UnknownField } from './fields.js'
import { people } from './fixtures.js'
import { CoreStore } from './store.js'
import type { Person, Viewer } from './types.js'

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

const as = (personId: string, ...roles: Viewer['roles'][number][]): Viewer => ({
  personId,
  roles: ['employee', ...roles],
})

describe.skipIf(!testDatabaseUrl)('person fields sealed per tier', () => {
  let pool: Pool
  let store: CoreStore
  let audit: ReadAudit
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    store = new CoreStore(pool, await createTestVault(pool))
    audit = new ReadAudit(pool)
    await store.upsertPerson(person(people.ceo, 'Ana', null))
    await store.upsertPerson(person(people.manager, 'Carla', people.ceo))
    await store.upsertPerson(person(people.analyst, 'Davi', people.manager))
    await store.upsertPerson(person(people.payroll, 'Paula', people.ceo))
    await store.writeField(people.analyst, 'phone', '+55 21 98888-7777')
    await store.writeField(people.analyst, 'salary', '7500.00')
  })

  afterAll(async () => {
    await close()
  })

  it('stores ciphertext under the key of the field tier', async () => {
    const { rows } = await pool.query<{ field: string; tier: string; key_id: string; ciphertext: Buffer }>(
      'SELECT field, tier, key_id, ciphertext FROM person_fields WHERE person_id = $1 ORDER BY field',
      [people.analyst],
    )
    expect(rows.map((row) => [row.field, row.tier, row.key_id])).toEqual([
      ['phone', 'personal', 'local:personal'],
      ['salary', 'pay', 'local:pay'],
    ])
    for (const row of rows) {
      expect(row.ciphertext.toString('latin1')).not.toMatch(/98888|7500/)
    }
  })

  it('gives the value to whom the policy allows and records the read', async () => {
    expect(await store.readField(as(people.analyst), people.analyst, 'phone', 'person_page')).toBe(
      '+55 21 98888-7777',
    )
    expect(
      await store.readField(as(people.payroll, 'payroll'), people.analyst, 'salary', 'payroll_close'),
    ).toBe('7500.00')
    const rows = await audit.listForSubject({ kind: 'person', id: people.analyst })
    expect(rows.map((row) => [row.viewerId, row.field, row.purpose, row.allowed])).toEqual([
      [people.payroll, 'salary', 'payroll_close', true],
      [people.analyst, 'phone', 'person_page', true],
    ])
  })

  it('denies the leader the salary and records the denied attempt', async () => {
    await expect(
      store.readField(as(people.manager), people.analyst, 'salary', 'person_page'),
    ).rejects.toThrow(FieldReadDenied)
    const [latest] = await audit.listForSubject({ kind: 'person', id: people.analyst })
    expect(latest).toMatchObject({ viewerId: people.manager, field: 'salary', tier: 'pay', allowed: false })
  })

  it('reads one field of many people in one go, with the same policy and audit', async () => {
    const values = await store.readFieldOfMany(
      as(people.payroll, 'payroll'),
      [people.analyst, people.manager],
      'phone',
      'person_page',
    )
    expect(values.get(people.analyst)).toBe('+55 21 98888-7777')
    expect(values.get(people.manager)).toBeNull()
    const denied = await store.readFieldOfMany(as(people.manager), [people.analyst], 'phone', 'person_page')
    expect(denied.get(people.analyst)).toBeNull()
    const rows = await audit.listForSubject({ kind: 'person', id: people.analyst })
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ viewerId: people.payroll, field: 'phone', allowed: true }),
        expect.objectContaining({ viewerId: people.manager, field: 'phone', allowed: false }),
      ]),
    )
  })

  it('lets only the listed agent read the listed field, and records who read it', async () => {
    expect(await store.readFieldAsAgent('admission', people.analyst, 'salary', 'admission_contract')).toBe(
      '7500.00',
    )
    await expect(
      store.readFieldAsAgent('admission', people.analyst, 'phone', 'admission_contract'),
    ).rejects.toThrow(FieldReadDenied)
    await expect(
      store.readFieldAsAgent('recruiting', people.analyst, 'salary', 'admission_contract'),
    ).rejects.toThrow(FieldReadDenied)
    const rows = await audit.listForSubject({ kind: 'person', id: people.analyst })
    expect(rows.slice(0, 3).map((row) => [row.agent, row.field, row.allowed])).toEqual([
      ['recruiting', 'salary', false],
      ['admission', 'phone', false],
      ['admission', 'salary', true],
    ])
  })

  it('returns nothing and records nothing for an empty field', async () => {
    const before = (await audit.listForSubject({ kind: 'person', id: people.manager })).length
    expect(await store.readField(as(people.manager), people.manager, 'address', 'person_page')).toBeNull()
    expect(await audit.listForSubject({ kind: 'person', id: people.manager })).toHaveLength(before)
  })

  it('refuses fields outside the list of tiers', async () => {
    await expect(store.readField(as(people.analyst), people.analyst, 'shoe_size', 'x')).rejects.toThrow(
      UnknownField,
    )
    await expect(store.writeField(people.analyst, 'shoe_size', '42')).rejects.toThrow(UnknownField)
  })

  it('removes a field written as empty', async () => {
    await store.writeField(people.manager, 'phone', '+55 21 97777-6666')
    await store.writeField(people.manager, 'phone', null)
    expect(await store.readField(as(people.manager), people.manager, 'phone', 'person_page')).toBeNull()
  })

  it('revises a field one change at a time, with the read recorded', async () => {
    const payroll = as(people.payroll, 'payroll')
    const add = (item: string) =>
      store.reviseField(payroll, people.manager, 'salary_history', 'test', (current) =>
        JSON.stringify([...(current ? (JSON.parse(current) as string[]) : []), item]),
      )
    await Promise.all(['a', 'b', 'c', 'd'].map(add))
    const stored = await store.readField(payroll, people.manager, 'salary_history', 'test')
    expect((JSON.parse(stored ?? '[]') as string[]).sort()).toEqual(['a', 'b', 'c', 'd'])
    const rows = await audit.listForSubject({ kind: 'person', id: people.manager })
    expect(rows.filter((row) => row.field === 'salary_history' && row.tier === 'pay')).toHaveLength(4)
  })

  it('keeps the field as it was when the change is refused or fails', async () => {
    const own = as(people.analyst)
    await expect(
      store.reviseField(as(people.manager), people.analyst, 'phone', 'test', () => 'x'),
    ).rejects.toThrow(FieldReadDenied)
    await expect(
      store.reviseField(own, people.analyst, 'phone', 'test', () => {
        throw new Error('refused')
      }),
    ).rejects.toThrow('refused')
    expect(await store.readField(own, people.analyst, 'phone', 'test')).toBe('+55 21 98888-7777')
  })

  it('opens a self declaration only to the person who wrote it', async () => {
    await store.writeField(people.analyst, 'self_declaration', '{}')
    const everyRole = as(people.payroll, 'people_team', 'payroll', 'listening_recipient', 'admin')
    await expect(
      store.readField(everyRole, people.analyst, 'self_declaration', 'person_page'),
    ).rejects.toThrow(FieldReadDenied)
    await expect(
      store.readField(as(people.manager), people.analyst, 'self_declaration', 'person_page'),
    ).rejects.toThrow(FieldReadDenied)
    expect(await store.readField(as(people.analyst), people.analyst, 'self_declaration', 'person_page')).toBe(
      '{}',
    )
  })
})
