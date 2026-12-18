import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { CoreStore } from '../../core/store.js'
import type { Pool } from '../../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../../db/test-database.js'
import { createTestVault } from '../../security/testing.js'
import { createPostgresTimeClockRepository } from '../postgres.js'
import type { TimeClockRepository } from '../repository.js'
import { testPerson } from '../testing.js'
import { createPostgresOwnClockRepository } from './postgres.js'
import type { OwnClockRepository } from './repository.js'
import { type Adjustment, defaultClockSettings } from './types.js'

const reader = { personId: people.analyst, purpose: 'time_clock' }

describe.skipIf(!testDatabaseUrl)('postgres own clock repository', () => {
  let pool: Pool
  let close: () => Promise<void>
  let repository: OwnClockRepository
  let punches: TimeClockRepository

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    await core.upsertPerson(testPerson(people.manager, 'Carla Teste', null))
    await core.upsertPerson(testPerson(people.analyst, 'Davi Teste', people.manager))
    repository = createPostgresOwnClockRepository(pool, vault)
    punches = createPostgresTimeClockRepository(pool, vault)
  })

  afterAll(async () => {
    await close()
  })

  it('starts with the default settings and keeps what the people team saves', async () => {
    expect(await repository.getSettings()).toEqual(defaultClockSettings)
    const saved = {
      ...defaultClockSettings,
      startsOn: '2027-01-04',
      contractTypes: ['CLT', 'Estágio'],
      employers: [{ name: 'Empresa Exemplo', taxId: '00.000.000/0001-00' }],
      softwareRegistration: 'BR 00 2027 000000-0',
      updatedBy: people.manager,
      updatedAt: '2027-01-02T12:00:00.000Z',
    }
    await repository.saveSettings(saved)
    await repository.saveSettings({ ...saved, toleranceMinutes: 5 })
    expect(await repository.getSettings()).toEqual({ ...saved, toleranceMinutes: 5 })
  })

  it('stores an exception per person and drops it when it is empty', async () => {
    const rule = {
      personId: people.analyst,
      punches: true,
      weekdayMinutes: [0, 360, 360, 360, 360, 360, 0],
      updatedBy: people.manager,
      updatedAt: '2027-01-02T12:00:00.000Z',
    }
    await repository.saveRule(rule)
    expect(await repository.listRules()).toEqual([rule])
    await repository.saveRule({ ...rule, punches: null, weekdayMinutes: null })
    expect(await repository.listRules()).toEqual([])
  })

  it('reads the contract type and employer of the active people', async () => {
    await pool.query(
      `INSERT INTO time_off_people (person_id, employer, contract_type, active)
       VALUES ($1, 'Empresa Exemplo', 'CLT', true), ($2, null, 'PJ', false)`,
      [people.analyst, people.manager],
    )
    expect(await repository.listContracts()).toEqual([
      { personId: people.analyst, contractType: 'CLT', employer: 'Empresa Exemplo' },
    ])
  })

  it('numbers own punches in order and lists them with their channel', async () => {
    const first = await repository.recordPunch({
      id: '00000000-0000-4000-9000-000000000001',
      personId: people.analyst,
      at: '2027-01-04T12:02:00.000Z',
      channel: 'web',
    })
    const second = await repository.recordPunch({
      id: '00000000-0000-4000-9000-000000000002',
      personId: people.analyst,
      at: '2027-01-04T15:43:00.000Z',
      channel: 'slack',
    })
    expect(second.recordNumber).toBe(first.recordNumber + 1)
    const listed = await punches.listPunches(
      reader,
      people.analyst,
      '2027-01-01T00:00:00.000Z',
      '2027-01-31T23:59:59.999Z',
    )
    expect(listed.map((punch) => [punch.source, punch.channel, punch.recordNumber])).toEqual([
      ['colmeia', 'web', first.recordNumber],
      ['colmeia', 'slack', second.recordNumber],
    ])
    const { rows } = await pool.query<{ sealed_at: Buffer }>(
      "SELECT sealed_at FROM time_punches WHERE source = 'colmeia'",
    )
    expect(rows.every((row) => !row.sealed_at.toString('latin1').includes('2027-01-04'))).toBe(true)
  })

  it('seals the details of an adjustment and updates its decision', async () => {
    const adjustment: Adjustment = {
      id: '00000000-0000-4000-9100-000000000001',
      personId: people.analyst,
      date: '2027-01-05',
      kind: 'missing_punch',
      time: '09:00',
      reason: 'Esqueci de bater ao chegar',
      status: 'pending',
      requestedAt: '2027-01-05T15:00:00.000Z',
      decidedBy: null,
      decidedAt: null,
      punchId: null,
    }
    await repository.saveAdjustment(adjustment)
    const { rows } = await pool.query<{ sealed_details: Buffer }>(
      'SELECT sealed_details FROM time_clock_adjustments',
    )
    expect(rows[0]?.sealed_details.toString('latin1')).not.toContain('Esqueci')
    expect(await repository.listAdjustments(reader, { status: 'pending' })).toEqual([adjustment])
    const decided = {
      ...adjustment,
      status: 'approved' as const,
      decidedBy: people.manager,
      decidedAt: '2027-01-05T16:00:00.000Z',
      punchId: '00000000-0000-4000-9000-000000000001',
    }
    await repository.updateAdjustment(decided)
    expect(await repository.getAdjustment(reader, adjustment.id)).toEqual(decided)
    expect(await repository.listAdjustments(reader, { status: 'pending' })).toEqual([])
    expect(
      await repository.listAdjustments(reader, { personIds: [people.analyst], from: '2027-01-06' }),
    ).toEqual([])
  })

  it('closes and reopens a month', async () => {
    expect(await repository.getClosing('2027-01')).toBeUndefined()
    const closing = {
      month: '2027-01',
      status: 'closed' as const,
      closedBy: people.manager,
      closedAt: '2027-02-02T12:00:00.000Z',
      reopenedBy: null,
      reopenedAt: null,
    }
    await repository.saveClosing(closing)
    expect(await repository.getClosing('2027-01')).toEqual(closing)
    const reopened = {
      ...closing,
      status: 'reopened' as const,
      reopenedBy: people.manager,
      reopenedAt: '2027-02-03T12:00:00.000Z',
    }
    await repository.saveClosing(reopened)
    expect(await repository.getClosing('2027-01')).toEqual(reopened)
  })
})
