import { describe, expect, it, vi } from 'vitest'
import { people } from '../core/fixtures.js'
import { importTimeClock } from './import.js'
import { PontoTelClient } from './pontotel/client.js'
import { fakePontoTel } from './pontotel/fake-pontotel.js'
import { InMemoryTimeClockRepository } from './repository.js'
import { memoryPeople, memoryTimeline, testPerson } from './testing.js'

const reader = { personId: people.analyst, purpose: 'test' }

const directory = memoryPeople([
  testPerson(people.manager, 'Carla Teste', null),
  testPerson(people.analyst, 'Davi Teste', people.manager),
])

const employees = [
  { id: 10, nome: 'Davi Teste', email: 'DAVI.teste@example.com' },
  { id: 11, nome: 'Carla Teste', email: 'carla.teste@example.com' },
  { id: 12, nome: 'Fora da Colmeia', email: 'fora@example.com' },
  { id: 13, nome: 'Sem e-mail', email: null },
]

const setup = (marcacoes: unknown[], afastamentos: unknown[] = []) => {
  const fake = fakePontoTel({ empregados: employees, marcacoes, afastamentos })
  const source = new PontoTelClient({
    baseUrl: 'https://provider.example/pontotel/api/v4',
    email: 'u',
    password: 'p',
    fetch: fake.fetch,
  })
  const repository = new InMemoryTimeClockRepository()
  const timeline = memoryTimeline()
  const run = (now: string, write = true) =>
    importTimeClock({
      source,
      repository,
      people: directory,
      timeline,
      now: new Date(now),
      timeZone: 'America/Sao_Paulo',
      write,
    })
  return { fake, repository, timeline, run }
}

describe('time clock import', () => {
  it('stores punches of people matched by work email and counts the rest', async () => {
    const { repository, run } = setup([
      { id: 1, empregado: { id: 10 }, dataHora: '2026-12-08T09:02:00-03:00' },
      { id: 2, empregado: { id: 11 }, dataHora: '2026-12-08T08:55:00-03:00' },
      { id: 3, empregado: { id: 12 }, dataHora: '2026-12-08T09:00:00-03:00' },
    ])
    const report = await run('2026-12-08T15:00:00-03:00')
    expect(report).toMatchObject({ write: true, punches: 2, unmatchedEmployees: 2, unmatchedPunches: 1 })
    const davi = await repository.listPunches(
      reader,
      people.analyst,
      '2026-12-08T00:00:00Z',
      '2026-12-09T00:00:00Z',
    )
    expect(davi).toEqual([
      expect.objectContaining({ at: '2026-12-08T12:02:00.000Z', externalId: '1', source: 'pontotel' }),
    ])
  })

  it('is idempotent and asks only for changes after the first run', async () => {
    const { fake, repository, run } = setup([
      { id: 1, empregado: { id: 10 }, dataHora: '2026-12-08T09:02:00-03:00' },
    ])
    await run('2026-12-08T15:00:00-03:00')
    await run('2026-12-08T15:10:00-03:00')
    const stored = await repository.listPunches(
      reader,
      people.analyst,
      '2026-12-01T00:00:00Z',
      '2026-12-31T00:00:00Z',
    )
    expect(stored).toHaveLength(1)
    const punchCalls = fake.calls.filter((c) => c.path === '/marcacoes/')
    expect(punchCalls[0]?.query.get('ultimaModificacaoEm')).toBeNull()
    expect(punchCalls[1]?.query.get('ultimaModificacaoEm')).toBe('maior-igual.2026-12-08T17:55:00.000Z')
  })

  it('removes punches the provider deleted', async () => {
    const data = [{ id: 1, empregado: { id: 10 }, dataHora: '2026-12-08T09:02:00-03:00', deletado: false }]
    const { repository, run } = setup(data)
    await run('2026-12-08T15:00:00-03:00')
    data[0] = { ...data[0], deletado: true } as (typeof data)[0]
    const report = await run('2026-12-08T16:00:00-03:00')
    expect(report.punchesRemoved).toBe(1)
    expect(
      await repository.listPunches(reader, people.analyst, '2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z'),
    ).toEqual([])
  })

  it('writes leave start and end to the timeline once, as health data without the reason', async () => {
    const { timeline, run } = setup(
      [],
      [
        { id: 5, empregado: { id: 10 }, inicio: '2026-11-20', fim: '2026-12-04', motivo: 'motivo sensível' },
        { id: 6, empregado: { id: 11 }, inicio: '2026-12-07', fim: null, motivo: null },
        { id: 7, empregado: { id: 11 }, inicio: '2027-01-10', fim: '2027-01-20', motivo: null },
      ],
    )
    await run('2026-12-08T15:00:00-03:00')
    await run('2026-12-08T16:00:00-03:00')
    expect(timeline.events.map((e) => [e.personId, e.type, e.occurredAt.slice(0, 10)])).toEqual([
      [people.analyst, 'leave_started', '2026-11-20'],
      [people.analyst, 'leave_ended', '2026-12-04'],
      [people.manager, 'leave_started', '2026-12-07'],
    ])
    expect(timeline.events.every((e) => e.tier === 'health' && !e.summary.includes('sensível'))).toBe(true)
  })

  it('counts what it would import and writes nothing in a dry run', async () => {
    const { fake, repository, timeline, run } = setup(
      [
        { id: 1, empregado: { id: 10 }, dataHora: '2026-12-08T09:02:00-03:00' },
        { id: 2, empregado: { id: 11 }, dataHora: '2026-12-08T08:55:00-03:00', deletado: true },
        { id: 3, empregado: { id: 12 }, dataHora: '2026-12-08T09:00:00-03:00' },
      ],
      [
        { id: 5, empregado: { id: 10 }, inicio: '2026-11-20', fim: '2026-12-04' },
        { id: 6, empregado: { id: 13 }, inicio: '2026-12-07', fim: null },
      ],
    )
    const written: string[] = []
    for (const method of ['savePunches', 'removePunches', 'saveLeave', 'setCursor'] as const) {
      vi.spyOn(repository, method).mockImplementation(async () => {
        written.push(method)
        return 0
      })
    }
    const report = await run('2026-12-08T15:00:00-03:00', false)
    await run('2026-12-08T16:00:00-03:00', false)
    expect(report).toEqual({
      write: false,
      peopleSeen: 4,
      punches: 1,
      punchesRemoved: 1,
      leaves: 1,
      eventsAppended: 0,
      unmatchedEmployees: 2,
      unmatchedPunches: 1,
      unmatchedLeaves: 1,
    })
    expect(written).toEqual([])
    expect(timeline.events).toEqual([])
    const punchCalls = fake.calls.filter((c) => c.path === '/marcacoes/')
    expect(punchCalls.map((c) => c.query.get('ultimaModificacaoEm'))).toEqual([null, null])
  })
})
