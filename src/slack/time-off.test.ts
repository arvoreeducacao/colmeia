import { describe, expect, it } from 'vitest'
import type { Person } from '../core/types.js'
import { type PhoneNotice, type PhoneNotifier, phoneNotifierOf } from '../phone/notices.js'
import { createTimeModule, loadTimeConfig } from '../time/index.js'
import { asViewer, memoryPeople, memoryTimeline } from '../time/testing.js'
import { createFakeSlackDirect } from './testing.js'
import { createTimeOffDecisionNotice, createTimeOffNotice, type TimeOffDecided } from './time-off.js'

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
    person('gente', 'Gabriela Souza', null),
    person('dp', 'Thalita Dias', null),
  ].map((entry) => [entry.id, entry]),
)

const holders: Record<string, string[]> = { people_team: ['gente', 'alone'], payroll: ['dp', 'gente'] }

const setup = (options: { roles?: boolean; phone?: PhoneNotifier } = {}) => {
  const direct = createFakeSlackDirect()
  const notices: PhoneNotice[] = []
  const deps = {
    core: { getPerson: async (id: string) => people.get(id) },
    direct,
    baseUrl: 'https://people.example.com',
    roles: options.roles ? { holders: async (role: string) => holders[role] ?? [] } : undefined,
    phone:
      options.phone ??
      (async (notice: PhoneNotice) => {
        notices.push(notice)
      }),
  }
  return { direct, notices, notify: createTimeOffNotice(deps), decided: createTimeOffDecisionNotice(deps) }
}

const decision = (overrides: Partial<TimeOffDecided> = {}): TimeOffDecided => ({
  id: 'request-1',
  personId: 'analyst',
  kind: 'vacation',
  status: 'approved',
  startDate: '2027-01-05',
  endDate: '2027-01-19',
  requestedStartDate: '2027-01-05',
  requestedEndDate: '2027-01-19',
  decidedBy: 'leader',
  ...overrides,
})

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

  it('sends the request to the people team when there is no leader who can receive it', async () => {
    const { direct, notify } = setup({ roles: true })
    const request = { id: 'r', kind: 'vacation', startDate: '2027-02-08', endDate: '2027-02-19' } as const
    expect(await notify({ ...request, personId: 'alone' })).toBe('sent_to_people_team')
    expect(direct.sent).toEqual([
      {
        userId: 'U-gabriela@example.com',
        email: 'gabriela@example.com',
        text: 'Caio pediu férias de 08/02 a 19/02 e não tem liderança que receba o pedido. Aprove ou ajuste na Colmeia: <https://people.example.com/time-off|férias e ausências>.',
      },
    ])
    direct.unknown.add('marcos@example.com')
    expect(await notify({ ...request, personId: 'analyst' })).toBe('sent_to_people_team')
    expect(await notify({ ...request, personId: 'orphan' })).toBe('sent_to_people_team')
  })

  it('tells the person the decision and payroll the approval', async () => {
    const { direct, decided } = setup({ roles: true })
    expect(await decided(decision())).toEqual({ person: true, payroll: 2 })
    expect(direct.sent.map((item) => [item.email, item.text])).toEqual([
      [
        'bruna@example.com',
        'Seu pedido de férias de 05/01 a 19/01 foi aprovado. Veja em <https://people.example.com/me/time-off|Férias e folgas>.',
      ],
      [
        'thalita@example.com',
        'Aprovado para Bruna: férias de 05/01 a 19/01. O pedido já está na fila da folha: <https://people.example.com/time-off|férias e ausências>.',
      ],
      ['gabriela@example.com', expect.stringContaining('Aprovado para Bruna')],
    ])
  })

  it('tells payroll whether the person sells days and wants the 13th advance', async () => {
    const { direct, decided } = setup({ roles: true })
    await decided({ ...decision(), sellDays: true, thirteenthAdvance: true })
    expect(direct.sent[1]?.text).toBe(
      'Aprovado para Bruna: férias de 05/01 a 19/01. Quer vender dias de férias e quer o adiantamento do 13º. O pedido já está na fila da folha: <https://people.example.com/time-off|férias e ausências>.',
    )
  })

  it('says when the dates changed, tells only the person of a decline and skips who decided', async () => {
    const { direct, decided } = setup({ roles: true })
    await decided(decision({ startDate: '2027-01-06', endDate: '2027-01-20', decidedBy: 'gente' }))
    expect(direct.sent.map((item) => item.email)).toEqual(['bruna@example.com', 'thalita@example.com'])
    expect(direct.sent[0]?.text).toBe(
      'Seu pedido de férias de 05/01 a 19/01 foi aprovado com outras datas: de 06/01 a 20/01. Veja em <https://people.example.com/me/time-off|Férias e folgas>.',
    )
    direct.sent.length = 0
    expect(
      await decided(
        decision({
          status: 'declined',
          kind: 'day_off',
          startDate: '2027-01-05',
          endDate: '2027-01-05',
          requestedStartDate: '2027-01-05',
          requestedEndDate: '2027-01-05',
        }),
      ),
    ).toEqual({ person: true, payroll: 0 })
    expect(direct.sent.map((item) => item.text)).toEqual([
      'Seu pedido de uma folga em 05/01 não foi aprovado. Converse com a sua liderança e peça outras datas em <https://people.example.com/me/time-off|Férias e folgas>.',
    ])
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

  it('goes out when the leader decides in the time module', async () => {
    const { direct, notify, decided } = setup({ roles: true })
    const time = createTimeModule({
      config: loadTimeConfig({}),
      people: memoryPeople([...people.values()]),
      timeline: memoryTimeline(),
      log: () => {},
    })
    time.onTimeOffRequested(async (request) => {
      await notify(request)
    })
    time.onTimeOffDecided(async (decision) => {
      await decided(decision)
    })
    const bruna = asViewer(time.routes, { personId: 'analyst', roles: ['employee'] })
    const created = await bruna.request('/time-off/requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'day_off', startDate: '2099-03-04', endDate: '2099-03-04' }),
    })
    const { id } = (await created.json()) as { id: string }
    const marcos = asViewer(time.routes, { personId: 'leader', roles: ['employee'] })
    const response = await marcos.request(`/time-off/requests/${id}/decline`, { method: 'POST' })
    expect(response.status).toBe(200)
    expect(direct.sent.map((item) => item.email)).toEqual(['marcos@example.com', 'bruna@example.com'])
  })
})

describe('time off phone notice', () => {
  const request = {
    id: 'request-1',
    personId: 'analyst',
    kind: 'vacation',
    startDate: '2027-01-05',
    endDate: '2027-01-19',
  } as const

  it('goes to the leader once, pointing at the team page', async () => {
    const { notify, notices } = setup({ roles: true })
    await notify(request)
    expect(notices).toEqual([
      { ref: 'time-off:request-1', email: 'marcos@example.com', path: '/me/team/time-off' },
    ])
  })

  it('goes to who got the Slack message when there is no leader', async () => {
    const { notify, notices, direct } = setup({ roles: true })
    direct.unknown.add('caio@example.com')
    await notify({ ...request, personId: 'orphan' })
    expect(notices).toEqual([{ ref: 'time-off:request-1', email: 'gabriela@example.com', path: '/decide' }])
  })

  it('tells the payroll that an approved request waits, and not the person who asked', async () => {
    const { decided, notices } = setup({ roles: true })
    await decided(decision())
    expect(notices).toEqual([
      { ref: 'time-off-payroll:request-1', email: 'thalita@example.com', path: '/decide' },
      { ref: 'time-off-payroll:request-1', email: 'gabriela@example.com', path: '/decide' },
    ])
  })

  it('says nothing about a declined request', async () => {
    const { decided, notices } = setup({ roles: true })
    await decided(decision({ status: 'declined' }))
    expect(notices).toEqual([])
  })

  it('does not hold back or break the Slack message when the notice service is down', async () => {
    const logs: string[] = []
    const phone = phoneNotifierOf(
      { PHONE_NOTICES_URL: 'https://notices.example.com/notices' },
      'https://people.example.com',
      {
        fetcher: (async () => {
          throw new TypeError('fetch failed')
        }) as typeof fetch,
        credentials: async () => ({ accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' }),
        pause: async () => {},
        log: (message) => logs.push(message),
      },
    )
    const { notify, direct } = setup({ phone })
    expect(await notify(request)).toBe('sent')
    expect(direct.sent).toHaveLength(1)
    await expect.poll(() => logs).toEqual(['phone notice not sent: TypeError'])
  })

  it('does not wait for a slow notice service', async () => {
    const { notify } = setup({ phone: () => new Promise<void>(() => {}) })
    expect(await notify(request)).toBe('sent')
  })
})
