import { describe, expect, it } from 'vitest'
import type { Viewer } from '../../core/types.js'
import { InMemoryTimeClockRepository } from '../repository.js'
import { memoryPeople, testPerson } from '../testing.js'
import { InMemoryTimeOffRepository } from '../time-off/repository.js'
import { InMemoryOwnClockRepository } from './repository.js'
import { formatReceiptCode, OwnClockService, zonedInstant } from './service.js'
import { defaultClockSettings } from './types.js'

const timeZone = 'America/Sao_Paulo'
const leader = testPerson('00000000-0000-4000-8000-000000000001', 'Caio Prado', null)
const lucia = testPerson('00000000-0000-4000-8000-000000000002', 'Lucia Ferraz', leader.id)
const rafael = testPerson('00000000-0000-4000-8000-000000000003', 'Rafael Lima', leader.id)
const gente = testPerson('00000000-0000-4000-8000-000000000004', 'Beatriz Nogueira', null)

const as = (personId: string, roles: Viewer['roles'] = ['employee']): Viewer => ({ personId, roles })

async function setup(
  options: { startsOn?: string | null; source?: 'colmeia' | 'external'; connected?: boolean } = {},
) {
  let now = new Date('2027-03-10T09:02:00-03:00')
  const punches = new InMemoryTimeClockRepository()
  const repository = new InMemoryOwnClockRepository(punches)
  const timeOff = new InMemoryTimeOffRepository()
  repository.contracts.push(
    { personId: lucia.id, contractType: 'CLT', employer: 'Empresa Exemplo' },
    { personId: rafael.id, contractType: 'PJ', employer: null },
  )
  await repository.saveSettings({
    ...defaultClockSettings,
    startsOn: options.startsOn === undefined ? '2027-03-01' : options.startsOn,
    contractTypes: ['CLT'],
    employers: [{ name: 'Empresa Exemplo', taxId: '00.000.000/0001-00' }],
  })
  let ids = 0
  const service = new OwnClockService({
    repository,
    punches,
    timeOff,
    people: memoryPeople([leader, lucia, rafael, gente]),
    receiptCode: (value) => Buffer.from(value).toString('base64url'),
    timeZone,
    extraDaysOff: [],
    source: options.source,
    punchUrl: options.source === 'external' ? 'https://ponto.example.com' : null,
    external:
      options.source === 'external'
        ? {
            status: async () => ({
              configured: options.connected !== false,
              lastReadAt: '2027-03-10T11:55:00.000Z',
              error: null,
            }),
            activePeople: () => new Set([lucia.id]),
          }
        : undefined,
    now: () => now,
    newId: () => `00000000-0000-4000-9000-${String(++ids).padStart(12, '0')}`,
  })
  return {
    service,
    repository,
    timeOff,
    at: (instant: string) => {
      now = new Date(instant)
    },
  }
}

describe('punching', () => {
  it('records the server time with a record number and a receipt', async () => {
    const { service } = await setup()
    const result = await service.punch(lucia.id, 'web', 'not_started')
    expect(result.kind).toBe('in')
    expect(result.status).toBe('working')
    expect(result.employer).toEqual({ name: 'Empresa Exemplo', taxId: '00.000.000/0001-00' })
    expect(result.receipt).toMatchObject({
      recordNumber: 1,
      date: '2027-03-10',
      time: '09:02',
      channel: 'web',
    })
    expect(result.receipt?.code).toMatch(/^[0-9A-F]{4}( [0-9A-F]{4}){3}$/)
  })

  it('refuses when the status changed, a second click or someone who does not punch', async () => {
    const { service, at } = await setup()
    await service.punch(lucia.id, 'web')
    await expect(service.punch(lucia.id, 'web', 'not_started')).rejects.toThrow('status_changed')
    await expect(service.punch(lucia.id, 'web')).rejects.toThrow('too_soon')
    at('2027-03-10T12:43:00-03:00')
    expect((await service.punch(lucia.id, 'slack', 'working')).status).toBe('on_break')
    await expect(service.punch(rafael.id, 'web')).rejects.toThrow('not_required')
  })

  it('applies only to who punches, from the start date', async () => {
    const { service } = await setup()
    expect(await service.appliesTo(lucia.id)).toBe(true)
    expect(await service.appliesTo(rafael.id)).toBe(false)
    expect(await (await setup({ startsOn: null })).service.appliesTo(lucia.id)).toBe(false)
  })

  it('stays off until the start date', async () => {
    const { service } = await setup({ startsOn: null })
    await expect(service.punch(lucia.id, 'web')).rejects.toThrow('clock_off')
    expect(await service.me(as(lucia.id))).toMatchObject({ enabled: false, required: true, today: null })
  })

  it('shows today with receipts on the person page', async () => {
    const { service, at } = await setup()
    await service.punch(lucia.id, 'web')
    at('2027-03-10T12:45:00-03:00')
    const me = await service.me(as(lucia.id))
    expect(me.today?.status).toBe('working')
    expect(me.today?.workedMinutes).toBe(223)
    expect(me.today?.punches.map((punch) => punch.receipt?.recordNumber)).toEqual([1])
    expect(me.monthAbsences).toBe(7)
  })
})

describe('adjustments', () => {
  it('lets the leader approve a missing punch, which becomes a punch marked as adjustment', async () => {
    const { service } = await setup()
    const asked = await service.requestAdjustment(as(lucia.id), {
      date: '2027-03-09',
      kind: 'missing_punch',
      time: '09:00',
      reason: 'Esqueci de bater ao chegar',
    })
    const pending = await service.pendingAdjustments(as(leader.id))
    expect(pending.map((item) => [item.id, item.personName, item.time])).toEqual([
      [asked.id, 'Lucia Ferraz', '09:00'],
    ])
    await expect(service.decide(as(lucia.id), asked.id, true)).rejects.toThrow('forbidden')
    await expect(service.decide(as(rafael.id), asked.id, true)).rejects.toThrow('forbidden')
    const decided = await service.decide(as(leader.id), asked.id, true)
    expect(decided).toMatchObject({ status: 'approved', decidedBy: leader.id })
    const month = await service.month(as(lucia.id), lucia.id, '2027-03')
    const day = month.days.find((item) => item.date === '2027-03-09')
    expect(day?.punches).toMatchObject([{ time: '09:00', channel: 'adjustment', recordNumber: 1 }])
    await expect(service.decide(as(leader.id), asked.id, false)).rejects.toThrow('not_pending')
  })

  it('turns an approved excused day into a day off', async () => {
    const { service } = await setup()
    const asked = await service.requestAdjustment(as(lucia.id), {
      date: '2027-03-08',
      kind: 'excused_day',
      time: null,
      reason: 'Consulta medica',
    })
    await service.decide(as(gente.id, ['people_team']), asked.id, true)
    const month = await service.month(as(lucia.id), lucia.id, '2027-03')
    const day = month.days.find((item) => item.date === '2027-03-08')
    expect(day?.dayOff).toBe('excused')
    expect(day?.flags).toEqual([])
  })

  it('refuses a future date, a time without a punch kind and a closed month', async () => {
    const { service } = await setup()
    const request = { kind: 'missing_punch' as const, time: '09:00', reason: 'x' }
    await expect(service.requestAdjustment(as(lucia.id), { ...request, date: '2027-03-11' })).rejects.toThrow(
      'invalid',
    )
    await expect(
      service.requestAdjustment(as(lucia.id), { ...request, date: '2027-03-10', time: '23:00' }),
    ).rejects.toThrow('invalid')
    await expect(
      service.requestAdjustment(as(lucia.id), { ...request, date: '2027-03-09', time: null }),
    ).rejects.toThrow('invalid')
    await service.close(as(gente.id, ['people_team']), '2027-03')
    await expect(service.requestAdjustment(as(lucia.id), { ...request, date: '2027-03-09' })).rejects.toThrow(
      'month_closed',
    )
  })

  it('lets the person cancel only a pending request of their own', async () => {
    const { service } = await setup()
    const asked = await service.requestAdjustment(as(lucia.id), {
      date: '2027-03-09',
      kind: 'excused_day',
      time: null,
      reason: 'x',
    })
    await expect(service.cancelAdjustment(as(rafael.id), asked.id)).rejects.toThrow('not_found')
    await service.cancelAdjustment(as(lucia.id), asked.id)
    await expect(service.cancelAdjustment(as(lucia.id), asked.id)).rejects.toThrow('not_pending')
    expect(await service.pendingAdjustments(as(leader.id))).toEqual([])
  })
})

describe('people team', () => {
  const people = as(gente.id, ['people_team'])

  it('reads the month of the company with the main pending item of each person', async () => {
    const { service, at } = await setup()
    at('2027-03-09T09:00:00-03:00')
    await service.punch(lucia.id, 'web')
    at('2027-03-10T09:00:00-03:00')
    await service.requestAdjustment(as(lucia.id), {
      date: '2027-03-09',
      kind: 'missing_punch',
      time: '18:00',
      reason: 'Esqueci a saida',
    })
    const company = await service.company(people, '2027-03')
    expect(company.rows.map((row) => row.name)).toEqual(['Lucia Ferraz'])
    expect(company.rows[0]).toMatchObject({
      absences: 6,
      incompleteDays: 1,
      pendingAdjustments: 1,
      pending: { kind: 'adjustment_pending', date: '2027-03-09' },
    })
    await expect(service.company(as(leader.id), '2027-03')).rejects.toThrow('forbidden')
  })

  it('closes and reopens a month and blocks decisions while closed', async () => {
    const { service } = await setup()
    const asked = await service.requestAdjustment(as(lucia.id), {
      date: '2027-03-09',
      kind: 'excused_day',
      time: null,
      reason: 'x',
    })
    await expect(service.close(people, '2027-04')).rejects.toThrow('invalid')
    await service.close(people, '2027-03')
    await expect(service.close(people, '2027-03')).rejects.toThrow('already_closed')
    await expect(service.decide(as(leader.id), asked.id, true)).rejects.toThrow('month_closed')
    await expect(service.punch(lucia.id, 'web')).rejects.toThrow('month_closed')
    expect(await service.pendingAdjustments(as(leader.id))).toEqual([])
    const reopened = await service.reopen(people, '2027-03')
    expect(reopened).toMatchObject({ status: 'reopened', reopenedBy: gente.id })
    await expect(service.reopen(people, '2027-03')).rejects.toThrow('not_closed')
    expect((await service.decide(as(leader.id), asked.id, true)).status).toBe('approved')
  })

  it('writes the payroll file with hours per person', async () => {
    const { service } = await setup()
    const csv = await service.payrollCsv(people, '2027-03')
    expect(csv.split('\n')[0]).toBe(
      'pessoa,email,previsto,trabalhado,horas_a_mais,horas_a_menos,faltas,dias_incompletos,intervalos_curtos,ajustes_pendentes',
    )
    expect(csv.split('\n')[1]).toBe('Lucia Ferraz,lucia.ferraz@example.com,64:00,0:00,0:00,0:00,7,0,0,0')
  })

  it('counts contract types, applies an exception and keeps others out of the settings', async () => {
    const { service } = await setup()
    const before = await service.settings(people)
    expect(before.contractTypes).toEqual([
      { name: 'CLT', count: 1 },
      { name: 'PJ', count: 1 },
    ])
    expect(before.withoutContractCount).toBe(2)
    expect(before.punchingCount).toBe(1)
    const after = await service.setRule(people, rafael.id, { punches: true, weekdayMinutes: null })
    expect(after.punchingCount).toBe(2)
    expect(after.exceptions.map((rule) => [rule.name, rule.punches, rule.contractType])).toEqual([
      ['Rafael Lima', true, 'PJ'],
    ])
    await expect(service.settings(as(lucia.id))).rejects.toThrow('forbidden')
  })

  it('keeps the mirror of a person away from the leader', async () => {
    const { service } = await setup()
    await expect(service.month(as(leader.id), lucia.id, '2027-03')).rejects.toThrow('forbidden')
    expect(await service.month(people, lucia.id, '2027-03')).toMatchObject({
      canDecide: true,
      personName: lucia.name,
    })
  })
})

describe('external time clock', () => {
  it('reads the punches of the provider but never punches, asks, decides or closes in the Colmeia', async () => {
    const { service } = await setup({ source: 'external' })
    const me = await service.me(as(lucia.id))
    expect(me).toMatchObject({
      source: 'external',
      punchUrl: 'https://ponto.example.com',
      balance: false,
      enabled: true,
      required: true,
    })
    await expect(service.punch(lucia.id, 'web')).rejects.toThrow('external_clock')
    await expect(
      service.requestAdjustment(as(lucia.id), {
        date: '2027-03-09',
        kind: 'excused_day',
        time: null,
        reason: 'Consulta',
      }),
    ).rejects.toThrow('external_clock')
    await expect(service.close(as(gente.id, ['people_team']), '2027-03')).rejects.toThrow('external_clock')
    await expect(service.payrollCsv(as(gente.id, ['people_team']), '2027-03')).rejects.toThrow(
      'external_clock',
    )
    expect(await service.pendingAdjustments(as(leader.id))).toEqual([])
    const month = await service.month(as(lucia.id), lucia.id, '2027-03')
    expect(month).toMatchObject({ source: 'external', canRequest: false, canDecide: false })
    const company = await service.company(as(gente.id, ['people_team']), '2027-03')
    expect(company).toMatchObject({ source: 'external', canClose: false, balance: false })
    expect(company.rows.map((row) => row.personId)).toEqual([lucia.id])
    expect(await service.settings(as(gente.id, ['people_team']))).toMatchObject({
      source: 'external',
      connection: { configured: true, lastReadAt: '2027-03-10T11:55:00.000Z', error: null },
      punchingCount: 1,
    })
  })

  it('applies only to who is in the provider, once it is connected', async () => {
    const { service } = await setup({ source: 'external' })
    expect(await service.appliesTo(lucia.id)).toBe(true)
    expect(await service.appliesTo(rafael.id)).toBe(false)
    const off = await setup({ source: 'external', connected: false })
    expect(await off.service.appliesTo(lucia.id)).toBe(false)
  })

  it('shows only punches and worked hours until the schedule is read', async () => {
    const { service } = await setup({ source: 'external' })
    const month = await service.month(as(lucia.id), lucia.id, '2027-03')
    expect(month.days.every((day) => day.expectedMinutes === 0 && day.balanceMinutes === 0)).toBe(true)
    expect(month.days.some((day) => day.flags.some((flag) => flag !== 'incomplete'))).toBe(false)
  })
})

describe('helpers', () => {
  it('turns a local date and time into an instant', () => {
    expect(zonedInstant('2027-03-09', '09:00', timeZone)).toBe('2027-03-09T12:00:00.000Z')
  })

  it('formats the check code in groups', () => {
    expect(formatReceiptCode(Buffer.from('abcdefgh').toString('base64url'))).toBe('6162 6364 6566 6768')
  })
})
