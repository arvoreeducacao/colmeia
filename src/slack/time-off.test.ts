import { describe, expect, it } from 'vitest'
import type { Person } from '../core/types.js'
import { createTimeModule, loadTimeConfig } from '../time/index.js'
import { asViewer, memoryPeople, memoryTimeline } from '../time/testing.js'
import { createFakeSlackDirect } from './testing.js'
import { createTimeOffNotice } from './time-off.js'

const person = (id: string, name: string, leaderId: string | null, status: Person['status'] = 'active') =>
  ({
    id,
    name,
    preferredName: null,
    workEmail: `${name.toLowerCase().split(' ')[0]}@example.com`,
    positionId: null,
    teamId: null,
    leaderId,
    status,
    startDate: '2026-01-05',
    endDate: null,
  }) satisfies Person

const people = new Map(
  [
    person('leader', 'Marcos Prado', 'director'),
    person('director', 'Diana Lopes', null),
    person('analyst', 'Bruna Reis', 'leader'),
    person('alone', 'Caio Lima', null),
    person('orphan', 'Davi Melo', 'gone'),
    person('gone', 'Elisa Rocha', null, 'offboarded'),
  ].map((entry) => [entry.id, entry]),
)

const setup = () => {
  const direct = createFakeSlackDirect()
  const notify = createTimeOffNotice({
    core: { getPerson: async (id) => people.get(id) },
    direct,
    baseUrl: 'https://people.example.com',
  })
  return { direct, notify }
}

describe('time off notice', () => {
  it('tells the direct leader in Slack, with the dates and the link, and nobody else', async () => {
    const { direct, notify } = setup()
    const result = await notify({
      id: 'request-1',
      personId: 'analyst',
      kind: 'vacation',
      startDate: '2027-01-05',
      endDate: '2027-01-19',
    })
    expect(result).toBe('sent')
    expect(direct.sent).toEqual([
      {
        userId: 'U-marcos@example.com',
        email: 'marcos@example.com',
        text: 'Bruna pediu férias de 05/01 a 19/01. Aprove ou ajuste o pedido na Colmeia: <https://people.example.com/time-off|pedidos do seu time>.',
      },
    ])
  })

  it('writes a single day off as one day', async () => {
    const { direct, notify } = setup()
    await notify({
      id: 'r',
      personId: 'analyst',
      kind: 'day_off',
      startDate: '2027-02-12',
      endDate: '2027-02-12',
    })
    expect(direct.sent[0]?.text).toContain('Bruna pediu uma folga em 12/02.')
  })

  it('sends nothing without a present leader or a Slack account', async () => {
    const { direct, notify } = setup()
    const request = { id: 'r', kind: 'day_off', startDate: '2027-02-12', endDate: '2027-02-12' } as const
    expect(await notify({ ...request, personId: 'alone' })).toBe('no_leader')
    expect(await notify({ ...request, personId: 'orphan' })).toBe('no_leader')
    direct.unknown.add('marcos@example.com')
    expect(await notify({ ...request, personId: 'analyst' })).toBe('unreachable')
    expect(direct.sent).toEqual([])
  })

  it('goes out when someone asks the time module for time off', async () => {
    const { direct, notify } = setup()
    const time = createTimeModule({
      config: loadTimeConfig({}),
      people: memoryPeople([...people.values()]),
      timeline: memoryTimeline(),
      log: () => {},
    })
    time.onTimeOffRequested(async (request) => {
      await notify(request)
    })
    const bruna = asViewer(time.routes, { personId: 'analyst', roles: ['employee'] })
    const created = await bruna.request('/time-off/requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'day_off', startDate: '2099-03-04', endDate: '2099-03-04' }),
    })
    expect(created.status).toBe(201)
    expect(direct.sent).toEqual([
      expect.objectContaining({
        email: 'marcos@example.com',
        text: expect.stringContaining('Bruna pediu uma folga em 04/03.'),
      }),
    ])
  })
})
