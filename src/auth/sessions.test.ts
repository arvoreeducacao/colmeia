import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { SENSITIVE_SESSION_TTL_MS, SESSION_TTL_MS, SessionStore } from './sessions.js'

const START = Date.parse('2026-12-01T12:00:00Z')

describe.skipIf(!testDatabaseUrl)('session length', () => {
  let pool: Pool
  let close: () => Promise<void>
  let clock = START
  let sessions: SessionStore

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const core = new CoreStore(pool)
    for (const [id, email] of [
      [people.analyst, 'ana@example.com'],
      [people.payroll, 'rui@example.com'],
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
        startDate: null,
        endDate: null,
      })
    sessions = new SessionStore(pool, () => clock, { sensitiveTtlMs: SENSITIVE_SESSION_TTL_MS })
    await sessions.grantRole(people.payroll, 'payroll')
  })

  afterAll(() => close())

  it('ends the session of a sensitive role after twelve hours', async () => {
    clock = START
    const { token } = await sessions.create(people.payroll)
    clock = START + SENSITIVE_SESSION_TTL_MS - 1000
    expect(await sessions.viewer(token)).toMatchObject({ personId: people.payroll })
    clock = START + SENSITIVE_SESSION_TTL_MS
    expect(await sessions.viewer(token)).toBeUndefined()
  })

  it('keeps the session of an employee for thirty days', async () => {
    clock = START
    const { token } = await sessions.create(people.analyst)
    clock = START + SESSION_TTL_MS - 1000
    expect(await sessions.viewer(token)).toMatchObject({ personId: people.analyst })
    clock = START + SESSION_TTL_MS
    expect(await sessions.viewer(token)).toBeUndefined()
  })

  it('applies the shorter length to a session that is older than the role', async () => {
    clock = START
    const { token } = await sessions.create(people.analyst)
    clock = START + 2 * SENSITIVE_SESSION_TTL_MS
    expect(await sessions.viewer(token)).toMatchObject({ roles: ['employee'] })
    await sessions.grantRole(people.analyst, 'people_team')
    expect(await sessions.viewer(token)).toBeUndefined()
    await sessions.revokeRole(people.analyst, 'people_team')
  })

  it('closes open sessions of who is not on the early access list', async () => {
    clock = START
    const { token } = await sessions.create(people.analyst)
    const { token: payrollToken } = await sessions.create(people.payroll)
    const listed = (...emails: string[]) =>
      new SessionStore(pool, () => clock, { earlyAccess: new Set(emails) })
    expect(await listed('other@example.com').viewer(token)).toBeUndefined()
    expect(await listed('other@example.com').viewer(token, { training: true })).toMatchObject({
      personId: people.analyst,
      trainingOnly: true,
    })
    expect(await listed('ana@example.com').viewer(token, { training: true })).not.toHaveProperty(
      'trainingOnly',
    )
    expect(await listed('other@example.com').admittedViewerOf(people.analyst)).toBeUndefined()
    expect(await listed('other@example.com').viewerOf(people.analyst)).toMatchObject({ roles: ['employee'] })
    expect(await listed('other@example.com').viewer(payrollToken)).toMatchObject({ personId: people.payroll })
    expect(await listed('ana@example.com').viewer(token)).toMatchObject({ personId: people.analyst })
    expect(await listed('ana@example.com').admittedViewerOf(people.analyst)).toBeDefined()
    expect(await sessions.viewer(token)).toMatchObject({ personId: people.analyst })
  })

  it('ends the roles that left the list, in the open session too, and keeps the listed ones', async () => {
    clock = START
    const { token } = await sessions.create(people.analyst)
    for (const role of ['people_team', 'payroll', 'admin', 'listening_recipient'] as const)
      await sessions.grantRole(people.analyst, role)
    const list = { 'Ana@Example.com': ['people_team'], 'rui@example.com': ['payroll'] } as const

    expect(await sessions.endUnlistedRoles({ ...list })).toBe(2)

    const viewer = await sessions.viewer(token)
    expect([...(viewer?.roles ?? [])].sort()).toEqual(['employee', 'listening_recipient', 'people_team'])
    expect(await sessions.holders('payroll')).toEqual([people.payroll])
    expect(await sessions.endUnlistedRoles({ ...list })).toBe(0)
  })

  it('ends the roles of one person without touching the others', async () => {
    await sessions.grantRole(people.analyst, 'payroll')
    expect(await sessions.endUnlistedRoles({ 'lia@example.com': ['admin'] }, people.analyst)).toBe(2)
    expect(await sessions.holders('payroll')).toEqual([people.payroll])
  })

  it('ends no role when the list is empty', async () => {
    expect(await sessions.endUnlistedRoles({})).toBe(0)
    expect(await sessions.holders('payroll')).toEqual([people.payroll])
  })
})
