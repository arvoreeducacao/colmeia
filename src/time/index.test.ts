import { describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { createTimeModule, loadTimeConfig } from './index.js'
import { fakePontoTel } from './pontotel/fake-pontotel.js'
import { asViewer, memoryPeople, memoryTimeline, testPerson } from './testing.js'

const directory = memoryPeople([testPerson(people.analyst, 'Davi Teste', null)])

describe('time module', () => {
  it('stays off without provider credentials and says why', () => {
    const logs: string[] = []
    const module = createTimeModule({
      config: loadTimeConfig({}),
      people: directory,
      timeline: memoryTimeline(),
      log: (message) => logs.push(message),
    })
    expect(module.startSync()).toBeUndefined()
    expect(logs).toEqual([
      'time clock import disabled: TIME_CLOCK_SOURCE is not pontotel',
      'vacation import disabled: VACATION_SHEET_ID and VACATION_IMPORT_FILE are not set',
    ])
  })

  it('keeps the vacation import off without the database, even when a source is set', async () => {
    const logs: string[] = []
    const module = createTimeModule({
      config: loadTimeConfig({ VACATION_IMPORT_FILE: '/nowhere/export.xlsx' }),
      people: directory,
      timeline: memoryTimeline(),
      log: (message) => logs.push(message),
    })
    expect(await module.importVacationsOnce()).toBeUndefined()
    expect(module.startSync()).toBeUndefined()
    expect(logs).toContain('vacation import disabled: it needs the database')
  })

  it('logs only counts and shows the clock as not connected in a dry run', async () => {
    const fake = fakePontoTel({
      empregados: [{ id: 1, nome: 'Davi Teste', email: 'davi.teste@example.com' }],
      marcacoes: [{ id: 9, empregado: { id: 1 }, dataHora: new Date(Date.now() - 60_000).toISOString() }],
      afastamentos: [],
    })
    const logs: string[] = []
    const module = createTimeModule({
      config: loadTimeConfig({
        TIME_CLOCK_SOURCE: 'pontotel',
        PONTOTEL_USERNAME: 'reader',
        PONTOTEL_PASSWORD: 'secret',
      }),
      people: directory,
      timeline: memoryTimeline(),
      fetch: fake.fetch,
      log: (message) => logs.push(message),
    })
    expect(await module.syncOnce()).toMatchObject({ write: false, punches: 1 })
    const app = asViewer(module.routes, { personId: people.analyst, roles: ['employee'] })
    const body = await (await app.request('/me/clock')).json()
    expect(body).toMatchObject({ connected: false, punches: [] })
    expect(logs).toEqual([
      'time clock import: {"write":false,"peopleSeen":1,"punches":1,"punchesRemoved":0,"leaves":0,"eventsAppended":0,"unmatchedEmployees":0,"unmatchedPunches":0,"unmatchedLeaves":0}',
    ])
  })

  it('imports and serves the clock of the signed-in person', async () => {
    const fake = fakePontoTel({
      empregados: [{ id: 1, nome: 'Davi Teste', email: 'davi.teste@example.com' }],
      marcacoes: [{ id: 9, empregado: { id: 1 }, dataHora: new Date(Date.now() - 60_000).toISOString() }],
      afastamentos: [],
    })
    const logs: string[] = []
    const module = createTimeModule({
      config: loadTimeConfig({
        TIME_CLOCK_SOURCE: 'pontotel',
        PONTOTEL_USERNAME: 'reader',
        PONTOTEL_PASSWORD: 'secret',
        TIME_CLOCK_IMPORT_WRITE: 'true',
      }),
      people: directory,
      timeline: memoryTimeline(),
      fetch: fake.fetch,
      log: (message) => logs.push(message),
    })
    expect(await module.syncOnce()).toMatchObject({ punches: 1 })
    const app = asViewer(module.routes, { personId: people.analyst, roles: ['employee'] })
    const body = await (await app.request('/me/clock')).json()
    expect(body.status).toBe('working')
    expect((await app.request('/time-off/board')).status).toBe(200)
    expect(logs[0]).toContain('"punches":1')
  })
})
