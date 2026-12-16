import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { memoryPeople, memoryTimeline, testPerson } from '../testing.js'
import { importVacations } from './import.js'
import type { RawTab } from './source.js'
import { InMemoryVacationImportStore } from './store.js'
import { sampleTabs, sheetPeople, staticSource } from './testing.js'

const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex')

function setup(tabs: () => RawTab[] = sampleTabs) {
  const store = new InMemoryVacationImportStore()
  const timeline = memoryTimeline()
  const listed: number[] = []
  const directory = memoryPeople(sheetPeople)
  const run = (write = true) =>
    importVacations({
      source: staticSource(tabs),
      store,
      people: {
        listPeople: async () => {
          listed.push(1)
          return directory.listPeople()
        },
      },
      timeline,
      fingerprint,
      timeZone: 'America/Sao_Paulo',
      write,
    })
  return { store, timeline, run, listed }
}

describe('vacation import', () => {
  it('brings the five tables in, matching people by e-mail and never creating one', async () => {
    const { store, run } = setup()
    const report = await run()

    expect(report.unmatchedEmails).toBe(2)
    expect(report.unusedTabs).toBe(1)
    expect(report.tables.people).toMatchObject({
      tab: 'Colaboradores',
      imported: 2,
      rejected: { unmatched_person: 1 },
    })
    expect([...store.people.keys()].sort()).toEqual([people.manager, people.analyst].sort())
    expect(store.people.get(people.analyst)).toEqual({
      personId: people.analyst,
      employer: 'Empresa Exemplo',
      contractType: 'CLT',
      payrollCode: '1042',
      active: true,
    })
    expect(store.people.get(people.manager)?.payrollCode).toBe('1001')

    const periods = [...store.accrualPeriods.values()].sort((a, b) => a.startDate.localeCompare(b.startDate))
    expect(periods).toMatchObject([
      {
        personId: people.analyst,
        startDate: '2025-02-10',
        endDate: '2026-02-09',
        entitledDays: 30,
        payrollTakenDays: 10,
        concessionDeadline: '2027-02-09',
        origin: 'payroll',
        baseDate: '2026-11-30',
      },
      { personId: people.analyst, startDate: '2026-02-10', payrollTakenDays: 0, origin: 'calculated' },
    ])

    expect(report.tables.requests).toMatchObject({
      tab: 'Solicitações',
      imported: 3,
      rejected: { unmatched_person: 1, invalid_dates: 1, unknown_status: 1 },
      unknownHeaders: 1,
    })
    expect(report.requestsByStatus).toEqual({ pending: 1, approved: 1, declined: 1, cancelled: 0 })
    expect(report.daysMismatch).toBe(1)
    const requests = [...store.requests.values()]
    const approved = requests.find((request) => request.status === 'approved')
    expect(approved).toMatchObject({
      personId: people.analyst,
      kind: 'vacation',
      startDate: '2027-01-11',
      endDate: '2027-01-20',
      requestedBy: people.analyst,
      requestedAt: '2026-12-01T12:30:00.000Z',
      decidedBy: people.manager,
      decidedAt: '2026-12-02T17:00:00.000Z',
      accrualPeriodId: periods[0]?.id,
      leaderId: people.manager,
      sentToAccountant: true,
      sentToAccountantAt: '2026-12-03T13:00:00.000Z',
      note: 'Viagem em família',
      leaderComment: 'Boa viagem',
      soldDays: 2,
      paymentDate: '2027-01-08',
    })
    const pending = requests.find((request) => request.status === 'pending')
    expect(pending).toMatchObject({
      personId: people.manager,
      leaderId: people.ceo,
      decidedBy: null,
      accrualPeriodId: null,
      sentToAccountant: false,
      note: null,
      soldDays: null,
    })
    expect(requests.find((request) => request.status === 'declined')).toMatchObject({
      startDate: '2026-12-04',
      decidedBy: people.manager,
    })

    expect([...store.holidays.values()]).toEqual([
      { date: '2026-12-24', name: 'Véspera de Natal' },
      { date: '2026-12-31', name: 'Véspera de Ano Novo' },
      { date: '2027-01-20', name: 'Dia do padroeiro' },
    ])
    expect(report.tables.holidays.rejected).toEqual({ invalid_date: 1 })
    expect(
      Object.fromEntries([...store.settings.values()].map((setting) => [setting.name, setting.value])),
    ).toEqual({
      payroll_admins: [people.peopleTeam, people.payroll].sort(),
      default_approver: people.ceo,
      minimum_notice_days: 30,
    })
  })

  it('keeps approved requests approved and records them on the timeline once', async () => {
    const { store, timeline, run } = setup()
    const first = await run()
    expect(first.eventsAppended).toBe(1)
    const approved = [...store.requests.values()].find((request) => request.status === 'approved')
    expect(timeline.events).toEqual([
      {
        id: approved?.id,
        personId: people.analyst,
        type: 'time_off_approved',
        occurredAt: '2026-12-02T17:00:00.000Z',
        source: 'time',
        tier: 'general',
        summary: 'Férias aprovadas de 11/01/2027 a 20/01/2027 (10 dias)',
        ref: `time:time-off:${approved?.id}`,
      },
    ])
  })

  it('changes nothing when it runs twice on the same sheet', async () => {
    const { store, timeline, run } = setup()
    await run()
    const writes = store.writes
    const snapshot = JSON.stringify([...store.requests.values()])
    const second = await run()
    expect(store.writes).toBe(writes)
    expect(JSON.stringify([...store.requests.values()])).toBe(snapshot)
    expect(timeline.events).toHaveLength(1)
    expect(second.eventsAppended).toBe(0)
    expect(second.tables.requests).toMatchObject({ imported: 0, unchanged: 3 })
    expect(second.tables.people).toMatchObject({ imported: 0, unchanged: 2 })
    expect(second.tables.accrualPeriods).toMatchObject({ imported: 0, unchanged: 2 })
    expect(second.tables.holidays).toMatchObject({ imported: 0, unchanged: 3 })
    expect(second.tables.settings).toMatchObject({ imported: 0, unchanged: 3 })
  })

  it('rewrites only the rows the sheet changed and keeps the same ids', async () => {
    let tabs = sampleTabs()
    const { store, timeline, run } = setup(() => tabs)
    await run()
    const ids = [...store.requests.keys()].sort()
    tabs = sampleTabs()
    const requests = tabs.find((tab) => tab.name === 'Solicitações')
    const pendingRow = requests?.rows[3]
    if (pendingRow) {
      pendingRow[9] = 'Aprovada'
      pendingRow[11] = 'ana.teste@example.com'
      pendingRow[12] = '10/12/2026 11:00'
    }
    const report = await run()
    expect(report.tables.requests).toMatchObject({ imported: 1, unchanged: 2 })
    expect([...store.requests.keys()].sort()).toEqual(ids)
    const changed = [...store.requests.values()].find((request) => request.personId === people.manager)
    expect(changed).toMatchObject({ status: 'approved', decidedBy: people.ceo })
    expect(timeline.events.map((event) => event.personId).sort()).toEqual(
      [people.manager, people.analyst].sort(),
    )
  })

  it('leaves a record changed in Colmeia alone while its sheet row stays the same', async () => {
    const { store, run } = setup()
    await run()
    const pending = [...store.requests.values()].find((request) => request.status === 'pending')
    if (!pending) throw new Error('missing pending request')
    store.requests.set(pending.id, { ...pending, status: 'approved', decidedBy: people.ceo })
    await run()
    expect(store.requests.get(pending.id)).toMatchObject({ status: 'approved', decidedBy: people.ceo })
  })

  it('reports what it would do without writing in a dry run', async () => {
    const { store, timeline, run } = setup()
    const report = await run(false)
    expect(report.write).toBe(false)
    expect(report.tables.requests.imported).toBe(3)
    expect(store.writes).toBe(0)
    expect(store.imported.size).toBe(0)
    expect(timeline.events).toEqual([])
  })

  it('imports a person who joins Colmeia after the first run', async () => {
    const tabs = () => {
      const all = sampleTabs()
      const requests = all.find((tab) => tab.name === 'Solicitações')
      requests?.rows.splice(2, 3)
      return all
    }
    const store = new InMemoryVacationImportStore()
    const everyone = [...sheetPeople]
    const run = () =>
      importVacations({
        source: staticSource(tabs),
        store,
        people: { listPeople: async () => everyone },
        timeline: memoryTimeline(),
        fingerprint,
        timeZone: 'America/Sao_Paulo',
        write: true,
      })
    expect((await run()).tables.requests.rejected).toMatchObject({ unmatched_person: 1 })
    everyone.push(testPerson('00000000-0000-4000-8000-0000000000f1', 'Zeca Fora', null))
    const second = await run()
    expect(second.tables.requests).toMatchObject({ imported: 1 })
    expect(second.tables.people).toMatchObject({ imported: 1, unchanged: 2 })
  })

  it('reports missing columns and skips a table without them', async () => {
    const { store, run } = setup(() => {
      const tabs = sampleTabs()
      const requests = tabs.find((tab) => tab.name === 'Solicitações')
      const header = requests?.rows[1]
      if (header) header[9] = 'Etapa'
      return tabs
    })
    const report = await run()
    expect(report.tables.requests).toMatchObject({ missingColumns: ['status'], imported: 0 })
    expect(store.requests.size).toBe(0)
    expect(store.people.size).toBe(2)
  })
})
