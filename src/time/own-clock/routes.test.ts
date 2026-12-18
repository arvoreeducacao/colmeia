import { describe, expect, it } from 'vitest'
import type { Viewer } from '../../core/types.js'
import { InMemoryTimeClockRepository } from '../repository.js'
import { asViewer, memoryPeople, testPerson } from '../testing.js'
import { InMemoryTimeOffRepository } from '../time-off/repository.js'
import { InMemoryOwnClockRepository } from './repository.js'
import { createOwnClockRoutes } from './routes.js'
import { OwnClockService } from './service.js'
import { defaultClockSettings } from './types.js'

const leader = testPerson('00000000-0000-4000-8000-000000000001', 'Caio Prado', null)
const lucia = testPerson('00000000-0000-4000-8000-000000000002', 'Lucia Ferraz', leader.id)
const gente = testPerson('00000000-0000-4000-8000-000000000004', 'Beatriz Nogueira', null)

async function app(viewer: Viewer) {
  const punches = new InMemoryTimeClockRepository()
  const repository = new InMemoryOwnClockRepository(punches)
  repository.contracts.push({ personId: lucia.id, contractType: 'CLT', employer: null })
  await repository.saveSettings({ ...defaultClockSettings, startsOn: '2027-03-01', contractTypes: ['CLT'] })
  const service = new OwnClockService({
    repository,
    punches,
    timeOff: new InMemoryTimeOffRepository(),
    people: memoryPeople([leader, lucia, gente]),
    receiptCode: (value) => Buffer.from(value).toString('base64url'),
    timeZone: 'America/Sao_Paulo',
    extraDaysOff: [],
    now: () => new Date('2027-03-10T09:02:00-03:00'),
  })
  return asViewer(createOwnClockRoutes(service), viewer)
}

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

describe('own clock routes', () => {
  it('punches and answers the receipt', async () => {
    const routes = await app({ personId: lucia.id, roles: ['employee'] })
    const response = await routes.request('/me/punches', json({ expected: 'not_started' }))
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ kind: 'in', receipt: { recordNumber: 1, time: '09:02' } })
    const again = await routes.request('/me/punches', json({ expected: 'not_started' }))
    expect(again.status).toBe(409)
    expect(await again.json()).toEqual({ error: 'status_changed' })
  })

  it('answers 400 for a bad body and 403 for the company view of an employee', async () => {
    const routes = await app({ personId: lucia.id, roles: ['employee'] })
    expect((await routes.request('/me/adjustments', json({ date: 'ontem' }))).status).toBe(400)
    expect((await routes.request('/company/months/2027-03')).status).toBe(403)
    expect((await routes.request('/settings')).status).toBe(403)
  })

  it('serves the company month and the payroll file to the people team', async () => {
    const routes = await app({ personId: gente.id, roles: ['people_team'] })
    const company = await routes.request('/company/months/2027-03')
    expect(company.status).toBe(200)
    expect(await company.json()).toMatchObject({ month: '2027-03', totals: { people: 1 } })
    const csv = await routes.request('/company/months/2027-03/payroll.csv')
    expect(csv.headers.get('content-type')).toContain('text/csv')
    expect(csv.headers.get('content-disposition')).toContain('ponto-2027-03.csv')
    expect((await routes.request('/company/months/2027-03/close', { method: 'POST' })).status).toBe(200)
    expect((await routes.request('/company/months/2027-03/close', { method: 'POST' })).status).toBe(409)
  })

  it('saves settings and an exception', async () => {
    const routes = await app({ personId: gente.id, roles: ['people_team'] })
    const saved = await routes.request('/settings', {
      ...json({
        ...defaultClockSettings,
        startsOn: '2027-04-01',
        updatedBy: undefined,
        updatedAt: undefined,
      }),
      method: 'PUT',
    })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ settings: { startsOn: '2027-04-01', updatedBy: gente.id } })
    const rule = await routes.request(`/settings/people/${leader.id}`, {
      ...json({ punches: true, weekdayMinutes: null }),
      method: 'PUT',
    })
    expect(await rule.json()).toMatchObject({ exceptions: [{ personId: leader.id, punches: true }] })
  })
})
