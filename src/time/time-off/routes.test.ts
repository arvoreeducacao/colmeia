import { describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import type { Viewer } from '../../core/types.js'
import { InMemoryTimeClockRepository } from '../repository.js'
import { asViewer, memoryPeople, memoryTimeline, testPerson } from '../testing.js'
import { InMemoryTimeOffRepository } from './repository.js'
import { createTimeOffRoutes } from './routes.js'
import { TimeOffService } from './service.js'

const team = '00000000-0000-4000-8000-0000000000b1'
const directory = memoryPeople([
  testPerson(people.manager, 'Carla Teste', null, { teamId: team }),
  testPerson(people.analyst, 'Davi Teste', people.manager, { teamId: team }),
  testPerson(people.peopleTeam, 'Gente Teste', null),
])

const service = () =>
  new TimeOffService({
    repository: new InMemoryTimeOffRepository(),
    leaves: new InMemoryTimeClockRepository(),
    people: directory,
    timeline: memoryTimeline(),
    timeZone: 'America/Sao_Paulo',
    extraDaysOff: [],
    now: () => new Date('2026-12-15T12:00:00-03:00'),
  })

const json = (method: string, payload?: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: payload === undefined ? undefined : JSON.stringify(payload),
})

describe('time off routes', () => {
  it('runs a request from the person to the approval of the leader', async () => {
    const shared = service()
    const routes = createTimeOffRoutes(shared)
    const davi = asViewer(routes, { personId: people.analyst, roles: ['employee'] })
    const carla = asViewer(routes, { personId: people.manager, roles: ['employee'] })
    const created = await davi.request(
      '/requests',
      json('POST', { kind: 'vacation', sellDays: false, startDate: '2027-01-04', endDate: '2027-01-08' }),
    )
    expect(created.status).toBe(201)
    const { id } = await created.json()
    expect((await davi.request(`/requests/${id}/approve`, json('POST', {}))).status).toBe(403)
    const approved = await carla.request(`/requests/${id}/approve`, json('POST', {}))
    expect(await approved.json()).toMatchObject({ status: 'approved' })
    expect((await carla.request(`/requests/${id}/decline`, json('POST'))).status).toBe(409)
    const board = await (await carla.request('/board?from=2027-01-04&days=5')).json()
    expect(board.people[0].items[0]).toMatchObject({ id, status: 'approved' })
  })

  it('says whether the vacations of the old tool are imported, on the board and on my time off', async () => {
    const viewer: Viewer = { personId: people.analyst, roles: ['employee'] }
    const off = asViewer(createTimeOffRoutes(service()), viewer)
    expect(await (await off.request('/board')).json()).toMatchObject({ imported: false })
    expect(await (await off.request('/me')).json()).toMatchObject({ imported: false })
    const on = asViewer(createTimeOffRoutes(service(), { imported: true }), viewer)
    expect(await (await on.request('/board')).json()).toMatchObject({ imported: true })
    expect(await (await on.request('/me')).json()).toMatchObject({ imported: true, requests: [] })
  })

  it('answers labor rule problems with the issues and bad input with 400', async () => {
    const app = asViewer(createTimeOffRoutes(service()), { personId: people.analyst, roles: ['employee'] })
    const response = await app.request(
      '/requests',
      json('POST', { kind: 'vacation', sellDays: false, startDate: '2027-01-08', endDate: '2027-01-10' }),
    )
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ error: 'clt_rules', issues: ['too_short', 'starts_before_rest'] })
    expect((await app.request('/requests', json('POST', { kind: 'trip' }))).status).toBe(400)
    expect((await app.request('/board?scope=team')).status).toBe(400)
    expect((await app.request('/board?scope=company')).status).toBe(403)
    expect((await app.request('/requests/missing/cancel', json('POST'))).status).toBe(404)
  })

  it('serves the time off of one person to the leader and refuses everyone else', async () => {
    const routes = createTimeOffRoutes(service())
    const carla = asViewer(routes, { personId: people.manager, roles: ['employee'] })
    const davi = asViewer(routes, { personId: people.analyst, roles: ['employee'] })
    const response = await carla.request(`/people/${people.analyst}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ personId: people.analyst, requests: [] })
    expect((await davi.request(`/people/${people.manager}`)).status).toBe(403)
    expect((await carla.request('/people/missing')).status).toBe(404)
  })

  it('lets the people team set the team minimum and download the payroll file', async () => {
    const shared = service()
    const routes = createTimeOffRoutes(shared)
    const viewer: Viewer = { personId: people.peopleTeam, roles: ['employee', 'people_team'] }
    const gente = asViewer(routes, viewer)
    const davi = asViewer(routes, { personId: people.analyst, roles: ['employee'] })
    expect((await davi.request(`/teams/${team}/minimum`, json('PUT', { minimum: 1 }))).status).toBe(403)
    expect(await (await gente.request(`/teams/${team}/minimum`, json('PUT', { minimum: 1 }))).json()).toEqual(
      { teamId: team, minimum: 1 },
    )
    await gente.request(
      '/records',
      json('POST', {
        personId: people.analyst,
        kind: 'day_off',
        startDate: '2026-12-11',
        endDate: '2026-12-11',
      }),
    )
    const file = await gente.request('/export.csv?from=2026-12-01&to=2026-12-31')
    expect(file.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(file.headers.get('content-disposition')).toBe(
      'attachment; filename="time-off-2026-12-01-2026-12-31.csv"',
    )
    expect((await file.text()).split('\n')).toHaveLength(3)
    expect((await gente.request('/export.csv?from=2026-12-31&to=2026-12-01')).status).toBe(400)
    const { items } = (await (await gente.request('/payroll')).json()) as { items: { id: string }[] }
    await gente.request('/payroll/sent', json('POST', { ids: items.map(({ id }) => id) }))
    expect((await davi.request('/payroll/sent')).status).toBe(403)
    const { batches } = (await (await gente.request('/payroll/sent')).json()) as {
      batches: { sentAt: string; items: unknown[] }[]
    }
    expect(batches).toHaveLength(1)
    expect(batches[0]?.items).toHaveLength(1)
    const again = await gente.request(`/payroll/sent.csv?at=${batches[0]?.sentAt}`)
    expect(again.headers.get('content-disposition')).toContain('time-off-payroll-')
    expect((await again.text()).split('\n')).toHaveLength(3)
    expect((await gente.request('/payroll/sent.csv?at=2020-01-01T00:00:00.000Z')).status).toBe(404)
    expect((await gente.request('/payroll/sent.csv?at=yesterday')).status).toBe(400)
  })
})
