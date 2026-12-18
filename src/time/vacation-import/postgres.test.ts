import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { CoreStore } from '../../core/store.js'
import type { Pool } from '../../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../../db/test-database.js'
import { createTestVault } from '../../security/testing.js'
import type { FieldVault } from '../../security/vault.js'
import { InMemoryTimeClockRepository } from '../repository.js'
import { createPostgresTimeOffRepository } from '../time-off/postgres.js'
import { TimeOffService } from '../time-off/service.js'
import { importVacations } from './import.js'
import {
  createPostgresVacationImportStore,
  createVacationImportFingerprint,
  type PostgresVacationImportStore,
} from './postgres.js'
import { sampleTabs, sheetPeople, staticSource } from './testing.js'

const reader = { personId: people.payroll, purpose: 'vacation_import_test' }

describe.skipIf(!testDatabaseUrl)('vacation import into postgres', () => {
  let close: () => Promise<void>
  let pool: Pool
  let vault: FieldVault
  let core: CoreStore
  let store: PostgresVacationImportStore

  const run = (write = true) =>
    importVacations({
      source: staticSource(sampleTabs),
      store,
      people: core,
      timeline: core,
      fingerprint: createVacationImportFingerprint(vault),
      timeZone: 'America/Sao_Paulo',
      write,
    })

  const snapshot = async () => {
    const tables = [
      'time_off_people',
      'time_off_accrual_periods',
      'time_off_requests',
      'time_off_holidays',
      'time_off_settings',
      'time_off_import_rows',
      'timeline_events',
    ]
    const rows: Record<string, unknown[]> = {}
    for (const table of tables) {
      rows[table] = (await pool.query(`SELECT * FROM ${table} ORDER BY 1`)).rows
    }
    return rows
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    pool = db.pool
    vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    for (const person of sheetPeople) await core.upsertPerson(person)
    store = createPostgresVacationImportStore(pool, vault)
  })

  afterAll(async () => {
    await close()
  })

  it('writes nothing in a dry run', async () => {
    const before = await snapshot()
    const report = await run(false)
    expect(report.tables.requests.imported).toBe(3)
    expect(await snapshot()).toEqual(before)
  })

  it('imports the sheet with notes, pay details and payroll codes sealed at rest', async () => {
    const report = await run()
    expect(report.tables.requests.imported).toBe(3)
    expect(report.eventsAppended).toBe(1)

    const { time_off_import_rows: _fingerprints, ...stored } = await snapshot()
    const raw = JSON.stringify(stored)
    for (const plain of ['Viagem em família', 'Boa viagem', '1042', '1001', '"soldDays"']) {
      expect(raw).not.toContain(plain)
    }
    const { rows } = await pool.query<{
      id: string
      status: string
      leader_id: string
      sent_to_accountant: boolean
    }>(
      `SELECT id, status, leader_id, sent_to_accountant FROM time_off_requests
       WHERE person_id = $1 AND status = 'approved'`,
      [people.analyst],
    )
    const approved = rows[0]
    expect(approved).toMatchObject({
      status: 'approved',
      leader_id: people.manager,
      sent_to_accountant: true,
    })
    const everyone = await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM people')
    expect(everyone.rows[0]?.count).toBe(sheetPeople.length)

    expect(await store.readRequestNotes(reader, approved?.id ?? '')).toEqual({
      note: 'Viagem em família',
      leaderComment: 'Boa viagem',
    })
    expect(await store.readRequestPay(reader, approved?.id ?? '')).toEqual({
      soldDays: 2,
      paymentDate: '2027-01-08',
    })
    expect(await store.readPayrollCode(reader, people.analyst)).toBe('1042')
    expect(await store.readRequestNotes(reader, 'not-an-id')).toBeNull()
    const audit = await pool.query<{ field: string; tier: string }>(
      'SELECT field, tier FROM read_audit WHERE viewer_id = $1 ORDER BY field',
      [people.payroll],
    )
    expect(audit.rows).toEqual([
      { field: 'payroll_code', tier: 'personal' },
      { field: 'time_off_notes', tier: 'personal' },
      { field: 'time_off_pay', tier: 'pay' },
    ])

    const events = await core.listEvents({ personId: people.analyst, roles: ['employee'] }, people.analyst)
    expect(events.map((event) => event.type)).toEqual(['time_off_approved'])
  })

  it('changes no row, sealed value or event on a second run', async () => {
    const before = await snapshot()
    const report = await run()
    expect(report.tables.requests).toMatchObject({ imported: 0, unchanged: 3 })
    const after = await snapshot()
    delete before.time_off_import_rows
    delete after.time_off_import_rows
    expect(after).toEqual(before)
  })

  it('lets the time off module use the imported holidays and requests', async () => {
    const service = new TimeOffService({
      repository: createPostgresTimeOffRepository(pool),
      leaves: new InMemoryTimeClockRepository(),
      people: core,
      timeline: core,
      timeZone: 'America/Sao_Paulo',
      extraDaysOff: [],
      now: () => new Date('2026-12-15T12:00:00-03:00'),
    })
    const analyst = { personId: people.analyst, roles: ['employee' as const] }
    await expect(
      service.request(analyst, {
        kind: 'vacation',
        sellDays: false,
        startDate: '2027-01-18',
        endDate: '2027-01-27',
      }),
    ).rejects.toMatchObject({ code: 'clt_rules', issues: ['starts_before_rest'] })
    const mine = await service.mine(analyst)
    expect(mine.requests.map((request) => request.status).sort()).toEqual(['approved', 'declined'])
    const board = await service.board(analyst, { scope: 'mine', from: '2026-12-21', days: 14 })
    expect(board.dates.find((day) => day.date === '2026-12-24')).toMatchObject({ holiday: true, rest: true })
  })
})
