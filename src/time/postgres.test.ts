import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ReadAudit } from '../security/audit.js'
import { createTestVault } from '../security/testing.js'
import { createPostgresTimeClockRepository, monthsBetween } from './postgres.js'
import type { TimeClockRepository } from './repository.js'
import { testPerson } from './testing.js'

const reader = { personId: people.analyst, purpose: 'time_clock' }

const punch = (externalId: string, at: string, personId: string = people.analyst) => ({
  id: `00000000-0000-4000-9000-${externalId.padStart(12, '0')}`,
  personId,
  at,
  source: 'pontotel',
  externalId,
  recordNumber: null,
  channel: null,
})

describe('months between two instants', () => {
  it('lists every month the range touches, in order', () => {
    expect(monthsBetween('2026-11-30T23:00:00Z', '2027-02-01T00:00:00Z')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ])
    expect(monthsBetween('2026-12-08T00:00:00Z', '2026-12-09T00:00:00Z')).toEqual(['2026-12'])
    expect(monthsBetween('2026-12-09T00:00:00Z', '2026-12-08T00:00:00Z')).toEqual([])
    expect(monthsBetween('not a date', '2026-12-08T00:00:00Z')).toEqual([])
  })
})

describe.skipIf(!testDatabaseUrl)('postgres time clock repository', () => {
  let pool: Pool
  let close: () => Promise<void>
  let repository: TimeClockRepository

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    await core.upsertPerson(testPerson(people.manager, 'Carla Teste', null))
    await core.upsertPerson(testPerson(people.analyst, 'Davi Teste', people.manager))
    repository = createPostgresTimeClockRepository(pool, vault)
  })

  afterAll(async () => {
    await close()
  })

  it('stores punches sealed and lists them by person and range in time order', async () => {
    await repository.savePunches([
      punch('2', '2026-12-08T21:00:00.000Z'),
      punch('1', '2026-12-08T12:02:00.000Z'),
      punch('3', '2026-11-30T12:00:00.000Z'),
      punch('4', '2026-12-08T12:30:00.000Z', people.manager),
    ])
    const listed = await repository.listPunches(
      reader,
      people.analyst,
      '2026-12-01T00:00:00.000Z',
      '2026-12-31T23:59:59.999Z',
    )
    expect(listed).toEqual([punch('1', '2026-12-08T12:02:00.000Z'), punch('2', '2026-12-08T21:00:00.000Z')])
    const { rows } = await pool.query<{ sealed_at: Buffer }>('SELECT sealed_at FROM time_punches')
    expect(rows.every((row) => !row.sealed_at.toString('latin1').includes('2026-12-08'))).toBe(true)
  })

  it('records who read the punches in the read audit', async () => {
    const audit = await new ReadAudit(pool).listForSubject({ kind: 'person', id: people.analyst })
    expect(audit).toContainEqual(
      expect.objectContaining({
        viewerId: people.analyst,
        field: 'time_punch',
        tier: 'personal',
        purpose: 'time_clock',
        allowed: true,
      }),
    )
  })

  it('updates a punch imported again and removes punches by source and id', async () => {
    await repository.savePunches([punch('1', '2026-12-08T12:05:00.000Z')])
    const range = ['2026-12-01T00:00:00.000Z', '2026-12-31T23:59:59.999Z'] as const
    expect((await repository.listPunches(reader, people.analyst, ...range))[0]?.at).toBe(
      '2026-12-08T12:05:00.000Z',
    )
    expect(await repository.removePunches('pontotel', ['1', '99'])).toBe(1)
    expect(await repository.removePunches('other', ['2'])).toBe(0)
    expect(await repository.removePunches('pontotel', [])).toBe(0)
    expect(
      (await repository.listPunches(reader, people.analyst, ...range)).map((item) => item.externalId),
    ).toEqual(['2'])
  })

  it('stores leaves with the reason sealed and lists them without it', async () => {
    const leave = {
      id: '00000000-0000-4000-9100-000000000001',
      personId: people.analyst,
      startDate: '2026-11-20',
      endDate: '2026-12-04',
      reason: 'motivo sensível',
      source: 'pontotel',
      externalId: '5',
    }
    await repository.saveLeave(leave)
    await repository.saveLeave({
      ...leave,
      id: '00000000-0000-4000-9100-000000000002',
      startDate: '2026-10-01',
      endDate: null,
      reason: null,
      externalId: '6',
    })
    await repository.saveLeave({ ...leave, endDate: '2026-12-05' })
    const listed = await repository.listLeaves(people.analyst)
    expect(listed).toEqual([
      {
        id: '00000000-0000-4000-9100-000000000002',
        personId: people.analyst,
        startDate: '2026-10-01',
        endDate: null,
        source: 'pontotel',
        externalId: '6',
      },
      {
        id: leave.id,
        personId: people.analyst,
        startDate: '2026-11-20',
        endDate: '2026-12-05',
        source: 'pontotel',
        externalId: '5',
      },
    ])
    expect(await repository.listLeaves(people.manager)).toEqual([])
    const { rows } = await pool.query<{ sealed_reason: Buffer | null }>(
      'SELECT sealed_reason FROM time_leaves WHERE sealed_reason IS NOT NULL',
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.sealed_reason?.toString('utf8')).not.toContain('sensível')
  })

  it('keeps sync cursors by name', async () => {
    expect(await repository.getCursor('pontotel')).toBeUndefined()
    await repository.setCursor('pontotel', '2026-12-08T15:00:00.000Z')
    await repository.setCursor('pontotel', '2026-12-08T16:00:00.000Z')
    expect(await repository.getCursor('pontotel')).toBe('2026-12-08T16:00:00.000Z')
  })
})
