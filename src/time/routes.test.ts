import { describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import type { Viewer } from '../core/types.js'
import { InMemoryTimeClockRepository } from './repository.js'
import { createTimeClockRoutes } from './routes.js'
import { asViewer, memoryPeople, testPerson } from './testing.js'

const directory = memoryPeople([
  testPerson(people.manager, 'Carla Teste', null),
  testPerson(people.analyst, 'Davi Teste', people.manager),
  testPerson(people.peer, 'Eva Teste', people.manager),
  testPerson(people.peopleTeam, 'Gente Teste', null),
])

const at = (local: string) => new Date(`${local}-03:00`).toISOString()

const pontotel = { baseUrl: 'https://pontotel.example', email: 'test', password: 'test', write: true }

async function setup(viewer: Viewer | undefined, connected = true) {
  const repository = new InMemoryTimeClockRepository()
  let n = 0
  const punch = (local: string) => ({
    id: `p${++n}`,
    personId: people.analyst,
    at: at(local),
    source: 'pontotel',
    externalId: `${n}`,
  })
  await repository.savePunches([
    punch('2026-12-07T09:00:00'),
    punch('2026-12-07T12:00:00'),
    punch('2026-12-07T13:00:00'),
    punch('2026-12-07T18:20:00'),
    punch('2026-12-08T09:02:00'),
  ])
  await repository.saveLeave({
    id: 'leave',
    personId: people.analyst,
    startDate: '2026-12-02',
    endDate: '2026-12-03',
    reason: null,
    source: 'pontotel',
    externalId: '1',
  })
  const routes = createTimeClockRoutes({
    repository,
    people: directory,
    config: {
      timeZone: 'America/Sao_Paulo',
      extraDaysOff: [],
      punchUrl: 'https://provider.example/punch',
      pontotel: connected ? pontotel : undefined,
    },
    now: () => new Date(at('2026-12-08T12:20:00')),
  })
  return asViewer(routes, viewer)
}

const self: Viewer = { personId: people.analyst, roles: ['employee'] }

describe('time clock routes', () => {
  it('shows the person their clock now, the week and the balances', async () => {
    const app = await setup(self)
    const response = await app.request('/me/clock')
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      date: '2026-12-08',
      status: 'working',
      workedMinutes: 198,
      punches: [{ time: '09:02', kind: 'in' }],
      weekBalanceMinutes: 20,
      monthBalanceMinutes: -940,
      punchUrl: 'https://provider.example/punch',
      connected: true,
    })
    expect(body.week.map((d: { date: string }) => d.date)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ])
  })

  it('says when the time clock provider is not connected, so the screen hides balances it cannot know', async () => {
    const app = await setup(self, false)
    expect(await (await app.request('/me/clock')).json()).toMatchObject({ connected: false })
    const mirror = await (await app.request(`/people/${people.analyst}/month?month=2026-12`)).json()
    expect(mirror).toMatchObject({ connected: false })
  })

  it('counts leave days and holidays as days off in the monthly mirror', async () => {
    const app = await setup(self)
    const body = await (await app.request(`/people/${people.analyst}/month?month=2026-12`)).json()
    const day = (date: string) => body.days.find((d: { date: string }) => d.date === date)
    expect(day('2026-12-02')).toMatchObject({ dayOff: true, expectedMinutes: 0 })
    expect(day('2026-12-25')).toMatchObject({ dayOff: true, expectedMinutes: 0 })
    expect(day('2026-12-01')).toMatchObject({ dayOff: false, expectedMinutes: 480, balanceMinutes: -480 })
  })

  it('opens the mirror to the people team and closes it to a peer', async () => {
    const asPeopleTeam = await setup({ personId: people.peopleTeam, roles: ['employee', 'people_team'] })
    expect((await asPeopleTeam.request(`/people/${people.analyst}/month`)).status).toBe(200)
    const asPeer = await setup({ personId: people.peer, roles: ['employee'] })
    expect((await asPeer.request(`/people/${people.analyst}/month`)).status).toBe(403)
  })

  it('asks for a session and validates the month', async () => {
    expect((await (await setup(undefined)).request('/me/clock')).status).toBe(401)
    const app = await setup(self)
    expect((await app.request(`/people/${people.analyst}/month?month=2026-13`)).status).toBe(400)
    expect((await app.request(`/people/${people.ceo}/month`)).status).toBe(404)
  })
})
