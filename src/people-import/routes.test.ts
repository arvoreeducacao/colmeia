import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import type { Role } from '../core/types.js'
import { exampleExport, InMemoryCore } from './fixtures.js'
import { createPeopleImportRoutes, type ImportReport, localDay } from './routes.js'

function apiAs(roles: Role[], core: InMemoryCore, logs: string[] = []) {
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', { personId: '00000000-0000-4000-8000-000000000006', roles })
    await next()
  })
  app.route(
    '/',
    createPeopleImportRoutes({
      core,
      allowedDomains: ['example.com'],
      today: () => '2026-12-16',
      log: (message) => logs.push(message),
    }),
  )
  return app
}

const send = (app: Hono<AuthEnv>, body: unknown, write = false) =>
  app.request(`/teamguide${write ? '?write=true' : ''}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('people import routes', () => {
  it('lets only the people team and admins import', async () => {
    const core = new InMemoryCore()
    expect((await send(apiAs(['employee'], core), exampleExport())).status).toBe(403)
    expect((await send(apiAs(['employee', 'admin'], core), exampleExport())).status).toBe(200)
  })

  it('refuses an export that does not parse', async () => {
    const response = await send(apiAs(['people_team'], new InMemoryCore()), { source: 'other' })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_export' })
  })

  it('counts without writing on a dry run', async () => {
    const core = new InMemoryCore()
    const logs: string[] = []
    const response = await send(apiAs(['people_team'], core, logs), exampleExport())
    const report = (await response.json()) as ImportReport
    expect(report).toMatchObject({
      write: false,
      people: { created: 6, active: 3, onLeave: 1, offboarded: 2 },
      teams: { created: 4, withLead: 2 },
      positions: { created: 3 },
      leaders: 2,
      fields: 5,
      problems: { rows: 6 },
    })
    expect(report.written).toBeUndefined()
    expect(core.writes).toBe(0)
    expect(core.timeline.size).toBe(0)
    expect(logs).toEqual([expect.stringContaining('dry run')])
    expect(logs.join(' ')).not.toContain('example.com')
  })

  it('writes the plan and changes nothing on a second run', async () => {
    const core = new InMemoryCore()
    const api = apiAs(['people_team'], core)
    const first = (await (await send(api, exampleExport(), true)).json()) as ImportReport
    expect(first.written).toMatchObject({ people: 6, positions: 3, fields: 5 })
    expect(first.written?.eventsAppended).toBe(first.events)
    expect(core.people.size).toBe(6)
    expect([...core.teams.values()].filter((team) => team.leadId)).toHaveLength(2)

    const writes = core.writes
    const second = (await (await send(api, exampleExport(), true)).json()) as ImportReport
    expect(second.people).toMatchObject({ created: 0, updated: 0, unchanged: 6 })
    expect(second.written).toMatchObject({ teams: 0, positions: 0, people: 0, eventsAppended: 0 })
    expect(core.writes).toBe(writes)
  })

  it('reads the calendar day in the company time zone', () => {
    expect(localDay(new Date('2026-12-17T02:00:00.000Z'), 'America/Sao_Paulo')).toBe('2026-12-16')
  })
})
