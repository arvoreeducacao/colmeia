import { describe, expect, it } from 'vitest'
import { AccountReadings } from '../accounts/readings.js'
import type { ExternalAccount, ReadSystemId } from '../accounts/types.js'
import { createAccessModule } from './index.js'
import {
  asViewer,
  employee,
  ids,
  memoryPeople,
  memoryTimeline,
  peopleTeam,
  person,
  positions,
} from './testing.js'

const team = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Dados', parentId: null, leadId: null }

const pleno = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Pleno', rank: 2, archived: false }
const retired = { ...pleno, id: '00000000-0000-4000-8000-0000000000c2', name: 'Trainee', archived: true }

const account = (email: string, extra: Partial<ExternalAccount> = {}): ExternalAccount => ({
  id: email,
  emails: [email],
  name: null,
  login: null,
  active: true,
  ...extra,
})

const reader = (systemId: ReadSystemId, accounts: ExternalAccount[]) => ({
  systemId,
  read: async () => accounts,
})

async function setup() {
  const people = memoryPeople([
    person(ids.peopleLead, 'Lia Fontes'),
    person(ids.bruno, 'Bruno Tavares'),
    person(ids.rafael, 'Rafael Nunes', { status: 'offboarded' }),
  ])
  const readings = new AccountReadings({
    readers: [
      reader('google', [
        account('lia.fontes@example.com'),
        account('caio.mendes@example.com', {
          name: 'Caio Mendes',
          createdAt: '2026-12-08T13:00:00.000Z',
        }),
        account('Nina@example.com', { emails: ['Nina@example.com', 'nina.reis@example.com'] }),
        account('only.google@example.com'),
        account('left@example.com', { active: false }),
        account('rafael.nunes@example.com'),
      ]),
      reader('slack', [
        account('caio.mendes@example.com', { title: 'Suporte', guest: true }),
        account('nina.reis@example.com', { name: 'Nina Reis' }),
        account('left@example.com'),
        account('only.slack@example.com'),
        account('rafael.nunes@example.com'),
      ]),
    ],
  })
  await readings.refresh()
  const timeline = memoryTimeline()
  const access = createAccessModule({
    people,
    timeline,
    readings,
    registry: {
      listTeams: async () => [team],
      listSeniorities: async () => [pleno, retired],
      upsertPerson: async (input) => {
        people.people.push(input)
        return input
      },
    },
    now: () => new Date('2026-12-22T12:00:00.000Z'),
  })
  const as = (viewer = peopleTeam) => asViewer(access.routes, viewer)
  const send = (method: string, body: unknown) => ({
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const list = async () =>
    ((await (await as().request('/board')).json()) as { unregistered: { email: string; outside: boolean }[] })
      .unregistered
  return { people, timeline, as, send, list }
}

const registration = {
  email: 'caio.mendes@example.com',
  name: 'Caio Mendes',
  positionId: positions[0]?.id,
  teamId: team.id,
  leaderId: ids.bruno,
  startDate: '2026-12-08',
}

describe('people with Google and Slack and no record', () => {
  it('lists each one once, only when both accounts are active and match nobody', async () => {
    const { list } = await setup()
    expect(await list()).toEqual([
      {
        email: 'caio.mendes@example.com',
        name: 'Caio Mendes',
        title: 'Suporte',
        since: '2026-12-08T13:00:00.000Z',
        guest: true,
        outside: false,
      },
      {
        email: 'nina@example.com',
        name: 'Nina Reis',
        title: null,
        since: null,
        guest: false,
        outside: false,
      },
    ])
  })

  it('registers the person once, with the start date on the timeline', async () => {
    const { as, send, list, people, timeline } = await setup()
    const [first, second] = await Promise.all([
      as().request('/unregistered/register', send('POST', registration)),
      as().request('/unregistered/register', send('POST', registration)),
    ])
    expect([first.status, second.status].sort()).toEqual([201, 404])
    const created = people.people.filter((item) => item.workEmail === registration.email)
    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({
      status: 'active',
      teamId: team.id,
      leaderId: ids.bruno,
      startDate: '2026-12-08',
    })
    expect(timeline.events.map((event) => event.type)).toEqual(['hired'])
    expect((await list()).map((item) => item.email)).toEqual(['nina@example.com'])
  })

  it('keeps the seniority next to the position, and refuses an archived one', async () => {
    const { as, send, people } = await setup()
    const register = async (seniorityId: string) =>
      (await as().request('/unregistered/register', send('POST', { ...registration, seniorityId }))).status
    expect(await register(retired.id)).toBe(422)
    expect(await register(pleno.id)).toBe(201)
    expect(people.people.at(-1)).toMatchObject({ workEmail: registration.email, seniorityId: pleno.id })
  })

  it('refuses an e-mail out of the list and a position, team or leader that does not exist', async () => {
    const { as, send, people } = await setup()
    const missing = '00000000-0000-4000-8000-0000000000ff'
    const status = async (patch: object) =>
      (await as().request('/unregistered/register', send('POST', { ...registration, ...patch }))).status
    expect(await status({ email: 'stranger@example.com' })).toBe(404)
    expect(await status({ positionId: missing })).toBe(422)
    expect(await status({ teamId: missing })).toBe(422)
    expect(await status({ leaderId: ids.rafael })).toBe(422)
    expect(await status({ startDate: '2026-02-31' })).toBe(400)
    expect(people.people).toHaveLength(3)
  })

  it('marks an account as external and brings it back', async () => {
    const { as, send, list } = await setup()
    const mark = (email: string, outside: boolean) =>
      as().request('/unregistered/outside', send('PUT', { email, outside }))
    expect((await mark('Caio.Mendes@example.com', true)).status).toBe(204)
    expect((await list()).map((item) => item.outside)).toEqual([true, false])
    expect((await mark('caio.mendes@example.com', false)).status).toBe(204)
    expect((await list()).map((item) => item.outside)).toEqual([false, false])
    expect((await mark('stranger@example.com', true)).status).toBe(404)
  })

  it('answers only the people team', async () => {
    const { as, send, people } = await setup()
    const outside = { email: registration.email, outside: true }
    expect((await as(employee).request('/board')).status).toBe(403)
    expect((await as(employee).request('/unregistered/register', send('POST', registration))).status).toBe(
      403,
    )
    expect((await as(employee).request('/unregistered/outside', send('PUT', outside))).status).toBe(403)
    expect(people.people).toHaveLength(3)
  })
})
