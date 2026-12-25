import { describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import type { Viewer } from '../../core/types.js'
import { InMemoryTimeClockRepository } from '../repository.js'
import { memoryPeople, memoryTimeline, testPerson } from '../testing.js'
import { InMemoryTimeOffRepository } from './repository.js'
import { type TimeOffError, TimeOffService } from './service.js'

const sales = '00000000-0000-4000-8000-0000000000b1'
const design = '00000000-0000-4000-8000-0000000000b2'
const extra1 = '00000000-0000-4000-8000-0000000000c1'
const extra2 = '00000000-0000-4000-8000-0000000000c2'

const directory = memoryPeople([
  testPerson(people.ceo, 'Ana Teste', null, { teamId: design, startDate: '2020-06-01' }),
  testPerson(people.manager, 'Carla Teste', people.ceo, { teamId: sales, startDate: '2025-01-06' }),
  testPerson(people.analyst, 'Davi Teste', people.manager, { teamId: sales, startDate: '2025-02-10' }),
  testPerson(people.peer, 'Eva Teste', people.manager, {
    teamId: sales,
    preferredName: 'Evinha',
    startDate: '2026-06-01',
  }),
  testPerson(extra1, 'Fabio Teste', people.manager, { teamId: sales }),
  testPerson(extra2, 'Gabi Teste', people.manager, { teamId: sales }),
  testPerson(people.peopleTeam, 'Gente Teste', people.ceo, { teamId: design }),
  testPerson(people.payroll, 'Folha Teste', people.ceo, { teamId: design }),
])

const as = (personId: string, ...roles: Viewer['roles'][number][]): Viewer => ({
  personId,
  roles: ['employee', ...roles],
})
const analyst = as(people.analyst)
const peer = as(people.peer)
const manager = as(people.manager)
const peopleTeam = as(people.peopleTeam, 'people_team')
const payroll = as(people.payroll, 'payroll')

function setup(
  onRequested?: ConstructorParameters<typeof TimeOffService>[0]['onRequested'],
  vacationNoticeDays?: number,
) {
  const repository = new InMemoryTimeOffRepository()
  const leaves = new InMemoryTimeClockRepository()
  const timeline = memoryTimeline()
  let n = 0
  const service = new TimeOffService({
    repository,
    leaves,
    people: directory,
    timeline,
    timeZone: 'America/Sao_Paulo',
    extraDaysOff: [],
    vacationNoticeDays,
    now: () => new Date('2026-12-15T12:00:00-03:00'),
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    onRequested,
  })
  return { service, repository, leaves, timeline }
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: TimeOffError) => error.code,
  )

describe('time off requests', () => {
  it('lets a person ask for vacation and checks the dates first', async () => {
    const { service } = setup()
    const request = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-13',
    })
    expect(request).toMatchObject({
      personId: people.analyst,
      status: 'pending',
      requestedStartDate: '2027-01-04',
    })
    expect(
      await code(
        service.request(analyst, {
          kind: 'vacation',
          sellDays: false,
          startDate: '2027-01-11',
          endDate: '2027-01-20',
        }),
      ),
    ).toBe('overlap')
    expect(
      await code(
        service.request(analyst, { kind: 'day_off', startDate: '2026-12-14', endDate: '2026-12-14' }),
      ),
    ).toBe('in_the_past')
    expect(
      await code(
        service.request(analyst, {
          kind: 'vacation',
          sellDays: false,
          startDate: '2027-02-10',
          endDate: '2027-02-01',
        }),
      ),
    ).toBe('invalid_dates')
    const error = await service
      .request(analyst, { kind: 'vacation', sellDays: false, startDate: '2027-02-04', endDate: '2027-02-06' })
      .catch((e) => e)
    expect(error).toMatchObject({ code: 'clt_rules', issues: ['too_short', 'starts_before_rest'] })
  })

  it('tells the listener about a request after it is saved, and keeps the request when the listener fails', async () => {
    const heard: unknown[] = []
    const { service, repository } = setup(async (request) => {
      heard.push(request)
      throw new Error('slack is down')
    })
    const request = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-13',
    })
    expect(heard).toEqual([
      {
        id: request.id,
        personId: people.analyst,
        kind: 'vacation',
        startDate: '2027-01-04',
        endDate: '2027-01-13',
        sellDays: false,
        thirteenthAdvance: false,
      },
    ])
    expect(await repository.get(request.id)).toMatchObject({ status: 'pending' })
  })

  it('asks for vacation with the notice of the company and the answers on selling days and the 13th', async () => {
    const { service, repository } = setup(undefined, 15)
    const vacation = { kind: 'vacation' as const, startDate: '2026-12-28', endDate: '2027-01-06' }
    expect(await code(service.request(analyst, vacation))).toBe('missing_answers')
    expect(await code(service.request(analyst, { ...vacation, sellDays: true }))).toBe('short_notice')
    const ok = await service.request(analyst, {
      kind: 'vacation',
      startDate: '2027-01-04',
      endDate: '2027-01-13',
      sellDays: true,
      thirteenthAdvance: true,
    })
    expect(await repository.get(ok.id)).toMatchObject({ sellDays: true, thirteenthAdvance: true })
    const dayOff = await service.request(analyst, {
      kind: 'day_off',
      startDate: '2026-12-16',
      endDate: '2026-12-16',
    })
    expect(dayOff).toMatchObject({ sellDays: null, thirteenthAdvance: null })
    expect((await service.mine(analyst)).vacationNoticeDays).toBe(15)
  })

  it('treats the holidays imported from the vacation tool like national ones', async () => {
    const { service, repository } = setup()
    const range = {
      kind: 'vacation' as const,
      sellDays: false,
      startDate: '2027-03-08',
      endDate: '2027-03-17',
    }
    repository.holidays.add('2027-03-10')
    expect(await service.request(analyst, range).catch((e) => e)).toMatchObject({
      code: 'clt_rules',
      issues: ['starts_before_rest'],
    })
    repository.holidays.clear()
    expect(await service.request(analyst, range)).toMatchObject({ status: 'pending' })
  })

  it('lets a leader above or the people team decide, never the person or a peer', async () => {
    const { service, timeline } = setup()
    const request = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    expect(await code(service.decide(analyst, request.id, { approve: true }))).toBe('forbidden')
    expect(await code(service.decide(peer, request.id, { approve: true }))).toBe('forbidden')
    const approved = await service.decide(manager, request.id, { approve: true })
    expect(approved).toMatchObject({ status: 'approved', decidedBy: people.manager })
    expect(await code(service.decide(peopleTeam, request.id, { approve: false }))).toBe('not_pending')
    expect(timeline.events).toEqual([
      expect.objectContaining({
        id: request.id,
        personId: people.analyst,
        type: 'time_off_approved',
        tier: 'general',
        summary: 'Férias aprovadas de 04/01/2027 a 08/01/2027 (5 dias)',
        ref: `time:time-off:${request.id}`,
      }),
    ])
  })

  it('approves on other dates and keeps what was asked', async () => {
    const { service, timeline } = setup()
    const request = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-13',
    })
    const approved = await service.decide(peopleTeam, request.id, {
      approve: true,
      startDate: '2027-01-11',
      endDate: '2027-01-20',
    })
    expect(approved).toMatchObject({
      startDate: '2027-01-11',
      endDate: '2027-01-20',
      requestedStartDate: '2027-01-04',
    })
    expect(timeline.events[0]?.summary).toBe('Férias aprovadas de 11/01/2027 a 20/01/2027 (10 dias)')
  })

  it('declines without history and lets only the person cancel a pending request', async () => {
    const { service, timeline } = setup()
    const first = await service.request(analyst, {
      kind: 'day_off',
      startDate: '2026-12-24',
      endDate: '2026-12-24',
    })
    expect((await service.decide(manager, first.id, { approve: false })).status).toBe('declined')
    const second = await service.request(analyst, {
      kind: 'day_off',
      startDate: '2026-12-31',
      endDate: '2026-12-31',
    })
    expect(await code(service.cancel(manager, second.id))).toBe('forbidden')
    expect((await service.cancel(analyst, second.id)).status).toBe('cancelled')
    expect(timeline.events).toEqual([])
  })

  it('lets the people team and payroll record time off already taken', async () => {
    const { service, timeline } = setup()
    expect(
      await code(
        service.record(manager, {
          personId: people.analyst,
          kind: 'vacation',
          startDate: '2026-07-06',
          endDate: '2026-07-20',
        }),
      ),
    ).toBe('forbidden')
    await service.record(payroll, {
      personId: people.analyst,
      kind: 'day_off',
      startDate: '2026-11-20',
      endDate: '2026-11-21',
    })
    expect(timeline.events[0]?.summary).toBe('Folga aprovada de 20/11/2026 a 21/11/2026')
  })
})

describe('time off board', () => {
  it('shows the leader the team, who stays each day and what waits for them', async () => {
    const { service } = setup()
    await service.setTeamMinimum(peopleTeam, sales, 4)
    const eva = await service.request(peer, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    await service.decide(manager, eva.id, { approve: true })
    const davi = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-13',
    })
    const board = await service.board(manager, { scope: 'mine', from: '2027-01-04', days: 7 })
    expect(board.people.map((p) => p.name)).toEqual(['Davi Teste', 'Evinha', 'Fabio Teste', 'Gabi Teste'])
    expect(board.minimum).toBe(4)
    expect(board.coverage.map((c) => c.present)).toEqual([3, 3, 3, 3, 3, null, null])
    expect(board.pending).toEqual([
      expect.objectContaining({
        id: davi.id,
        canDecide: true,
        days: 10,
        cltIssues: [],
        suggestion: { startDate: '2027-01-11', endDate: '2027-01-20' },
      }),
    ])
    expect(board.pending[0]?.check.shortDays.map((d) => d.date)).toEqual([
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
    ])
    const daviRow = board.people.find((p) => p.id === people.analyst)
    expect(daviRow?.items).toEqual([expect.objectContaining({ status: 'pending', belowMinimum: true })])
    expect(board.stats).toMatchObject({ approvedInWindow: 1, pendingToDecide: 1, teamSize: 4 })
  })

  it('shows a person without reports their own team and keeps the company view to the back office', async () => {
    const { service } = setup()
    const board = await service.board(analyst, { scope: 'mine', from: '2027-01-04', days: 7 })
    expect(board.people.map((p) => p.name)).toEqual([
      'Carla Teste',
      'Davi Teste',
      'Evinha',
      'Fabio Teste',
      'Gabi Teste',
    ])
    expect(await code(service.board(analyst, { scope: 'company' }))).toBe('forbidden')
    expect(await code(service.board(analyst, { scope: 'team', teamId: design }))).toBe('forbidden')
    expect((await service.board(peopleTeam, { scope: 'company' })).people).toHaveLength(8)
  })

  it('counts a leave in coverage but draws it only for who reads health data', async () => {
    const { service, leaves } = setup()
    await leaves.saveLeave({
      id: 'leave-1',
      personId: people.analyst,
      startDate: '2027-01-04',
      endDate: '2027-01-05',
      reason: 'não aparece',
      source: 'pontotel',
      externalId: '1',
    })
    const asManager = await service.board(manager, {
      scope: 'team',
      teamId: sales,
      from: '2027-01-04',
      days: 2,
    })
    expect(asManager.coverage.map((c) => c.present)).toEqual([4, 4])
    expect(asManager.people.find((p) => p.id === people.analyst)?.items).toEqual([])
    const asPayroll = await service.board(payroll, {
      scope: 'team',
      teamId: sales,
      from: '2027-01-04',
      days: 2,
    })
    const drawn = asPayroll.people.find((p) => p.id === people.analyst)?.items
    expect(drawn).toEqual([
      expect.objectContaining({ kind: 'leave', startDate: '2027-01-04', endDate: '2027-01-05' }),
    ])
    expect(JSON.stringify(asPayroll)).not.toContain('não aparece')
  })

  it('lists vacation balances that expire within the next 90 days', async () => {
    const { service } = setup()
    const board = await service.board(peopleTeam, { scope: 'company' })
    expect(board.balancesDue).toEqual([
      expect.objectContaining({
        name: 'Carla Teste',
        remainingDays: 30,
        deadline: '2027-01-05',
        scheduled: null,
      }),
      expect.objectContaining({ name: 'Davi Teste', remainingDays: 30, deadline: '2027-02-09' }),
    ])
  })

  it('shows a vacation balance only to the person, their leaders and the back office', async () => {
    const { service } = setup()
    const names = async (viewer: typeof analyst) =>
      (await service.board(viewer, { scope: 'team', teamId: sales })).balancesDue.map((due) => due.name)
    expect(await names(analyst)).toEqual(['Davi Teste'])
    expect(await names(peer)).toEqual([])
    expect(await names(manager)).toEqual(['Carla Teste', 'Davi Teste'])
    expect(await names(payroll)).toEqual(['Carla Teste', 'Davi Teste'])
    expect((await service.board(peer, { scope: 'team', teamId: sales })).people.length).toBeGreaterThan(1)
  })
})

describe('what a colleague sees of the time off of the team', () => {
  async function teamAway() {
    const context = setup()
    const { service, leaves } = context
    await service.setTeamMinimum(peopleTeam, sales, 4)
    const ask = (viewer: Viewer, kind: 'vacation' | 'day_off', startDate: string, endDate: string) =>
      service.request(viewer, {
        kind,
        startDate,
        endDate,
        ...(kind === 'vacation' ? { sellDays: true } : {}),
      })
    const approved = await ask(peer, 'vacation', '2027-01-04', '2027-01-08')
    await service.decide(manager, approved.id, { approve: true })
    await ask(peer, 'vacation', '2027-01-18', '2027-01-22')
    const declined = await ask(peer, 'vacation', '2027-01-25', '2027-01-29')
    await service.decide(manager, declined.id, { approve: false })
    const dayOff = await ask(as(extra1), 'day_off', '2027-01-05', '2027-01-05')
    await service.decide(manager, dayOff.id, { approve: true })
    await leaves.saveLeave({
      id: 'leave-2',
      personId: extra2,
      startDate: '2027-01-06',
      endDate: '2027-01-07',
      reason: 'reservado',
      source: 'pontotel',
      externalId: '2',
    })
    await ask(analyst, 'vacation', '2027-01-04', '2027-01-08')
    return context
  }
  const january = { from: '2027-01-04', days: 28 }
  const itemsOf = (board: Awaited<ReturnType<TimeOffService['board']>>, personId: string) =>
    board.people.find((person) => person.id === personId)?.items.map((item) => [item.kind, item.status])

  for (const options of [
    { scope: 'mine', ...january },
    { scope: 'team', teamId: sales, ...january },
  ] as const) {
    it(`shows only approved vacation of a colleague, with scope ${options.scope}`, async () => {
      const { service } = await teamAway()
      const board = await service.board(analyst, options)
      expect(itemsOf(board, people.peer)).toEqual([['vacation', 'approved']])
      expect(board.people.find((person) => person.id === people.peer)?.items[0]).toMatchObject({
        startDate: '2027-01-04',
        endDate: '2027-01-08',
      })
      expect(itemsOf(board, extra1)).toEqual([])
      expect(itemsOf(board, extra2)).toEqual([])
      expect(itemsOf(board, people.analyst)).toEqual([['vacation', 'pending']])
      expect(board.pending.filter((card) => card.personId !== people.analyst)).toEqual([])
      expect(board.balancesDue.filter((due) => due.personId !== people.analyst)).toEqual([])
      expect(board.minimum).toBeNull()
      expect(board.coverage.every((day) => day.present === null)).toBe(true)
      for (const card of board.pending) {
        expect(card.check).toEqual({ minimum: null, lowestPresent: null, shortDays: [] })
        expect(card.suggestion).toBeNull()
      }
    })
  }

  it('keeps the whole picture for the leader, the people team and payroll', async () => {
    const { service } = await teamAway()
    for (const viewer of [manager, peopleTeam, payroll]) {
      const board = await service.board(viewer, { scope: 'team', teamId: sales, ...january })
      expect(itemsOf(board, people.peer)).toEqual([
        ['vacation', 'approved'],
        ['vacation', 'pending'],
      ])
      expect(itemsOf(board, extra1)).toEqual([['day_off', 'approved']])
      expect(board.pending.map((card) => card.personId).sort()).toEqual([people.analyst, people.peer].sort())
      expect(board.minimum).toBe(4)
      expect(board.coverage[1]?.present).toBe(3)
      expect(board.pending.find((card) => card.personId === people.analyst)?.check.minimum).toBe(4)
    }
  })
})

describe('my time off', () => {
  it('lists my requests, newest first, and the vacation periods still open', async () => {
    const { service } = setup()
    await service.request(analyst, { kind: 'day_off', startDate: '2026-12-24', endDate: '2026-12-24' })
    await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    await service.request(peer, { kind: 'day_off', startDate: '2026-12-24', endDate: '2026-12-24' })
    const mine = await service.mine(analyst)
    expect(mine.requests.map((r) => r.startDate)).toEqual(['2027-01-04', '2026-12-24'])
    expect(mine.periods).toEqual([
      expect.objectContaining({ acquiredFrom: '2025-02-10', deadline: '2027-02-09', remainingDays: 30 }),
    ])
  })
})

const withPeriods = () => {
  const context = setup()
  context.repository.accruals.push(
    {
      id: '00000000-0000-4000-8300-000000000001',
      personId: people.analyst,
      startDate: '2025-02-10',
      endDate: '2026-02-09',
      entitledDays: 30,
      payrollTakenDays: 22,
      concessionDeadline: '2027-02-09',
      baseDate: '2026-11-30',
      origin: 'payroll',
    },
    {
      id: '00000000-0000-4000-8300-000000000002',
      personId: people.analyst,
      startDate: '2026-02-10',
      endDate: '2027-02-09',
      entitledDays: 30,
      payrollTakenDays: 0,
      concessionDeadline: null,
      baseDate: '2026-11-30',
      origin: 'payroll',
    },
  )
  return context
}

describe('vacation balance from payroll periods', () => {
  it('shows the person the payroll balance and the period still being acquired, and the leader only the first', async () => {
    const { service } = withPeriods()
    expect((await service.mine(analyst)).periods).toEqual([
      expect.objectContaining({ remainingDays: 8, inProgress: false, preferredBy: '2026-12-09' }),
      expect.objectContaining({ remainingDays: 30, inProgress: true }),
    ])
    expect((await service.ofPerson(manager, people.analyst)).periods).toEqual([
      expect.objectContaining({ remainingDays: 8, inProgress: false }),
    ])
    const board = await service.board(peopleTeam, { scope: 'company' })
    expect(board.balancesDue).toContainEqual(
      expect.objectContaining({ name: 'Davi Teste', remainingDays: 8, deadline: '2027-02-09' }),
    )
  })

  it('ties a request to the oldest period with balance and refuses more days than the balance', async () => {
    const { service } = withPeriods()
    const first = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    expect(first.accrualPeriodId).toBe('00000000-0000-4000-8300-000000000001')
    const second = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-02-01',
      endDate: '2027-02-10',
    })
    expect(second.accrualPeriodId).toBe('00000000-0000-4000-8300-000000000001')
    expect(
      await code(
        service.request(analyst, {
          kind: 'vacation',
          sellDays: false,
          startDate: '2027-03-01',
          endDate: '2027-03-30',
        }),
      ),
    ).toBe('no_balance')
    expect((await service.mine(analyst)).periods.map((period) => period.remainingDays)).toEqual([8, 30])
  })

  it('keeps showing payroll days whose deadline passed, first to be taken', async () => {
    const { service, repository } = withPeriods()
    repository.accruals.push({
      id: '00000000-0000-4000-8300-000000000003',
      personId: people.analyst,
      startDate: '2023-02-10',
      endDate: '2024-02-09',
      entitledDays: 30,
      payrollTakenDays: 18,
      concessionDeadline: '2025-02-09',
      baseDate: '2026-11-30',
      origin: 'payroll',
    })
    expect((await service.mine(analyst)).periods.map((period) => period.remainingDays)).toEqual([12, 8, 30])
    const board = await service.board(peopleTeam, { scope: 'company' })
    expect(board.balancesDue).toContainEqual(
      expect.objectContaining({ name: 'Davi Teste', remainingDays: 12, deadline: '2025-02-09' }),
    )
    const request = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-15',
    })
    expect(request.accrualPeriodId).toBe('00000000-0000-4000-8300-000000000003')
    await service.decide(manager, request.id, { approve: true })
    expect((await service.mine(analyst)).periods.map((period) => period.remainingDays)).toEqual([8, 30])
  })

  it('leaves the own request and balance out of the team panel of the person', async () => {
    const { service } = withPeriods()
    await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    const team = await service.board(analyst, { scope: 'mine' })
    expect(team.pending.map((card) => card.personId)).not.toContain(people.analyst)
    expect(team.balancesDue.map((balance) => balance.personId)).not.toContain(people.analyst)
    const company = await service.board(peopleTeam, { scope: 'company' })
    expect(company.pending.map((card) => card.personId)).toContain(people.analyst)
  })
})

describe('estimated vacation periods and contractors', () => {
  const overdueEstimate = {
    id: '00000000-0000-4000-8300-000000000009',
    personId: people.analyst,
    startDate: '2024-12-05',
    endDate: '2025-12-04',
    entitledDays: 30,
    payrollTakenDays: 0,
    concessionDeadline: '2026-12-04',
    baseDate: '2026-11-30',
    origin: 'calculated' as const,
  }

  it('marks payroll periods as known and keeps their deadline', async () => {
    const { service } = withPeriods()
    const periods = (await service.mine(analyst)).periods
    expect(periods.map((period) => [period.estimated, period.deadline])).toEqual([
      [false, '2027-02-09'],
      [false, '2028-02-09'],
    ])
    await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    const board = await service.board(manager, { scope: 'mine' })
    expect(board.pending.map((card) => card.estimatedBalance)).toEqual([false])
  })

  it('marks an estimated period of an employee and keeps its deadline and the warning', async () => {
    const { service, repository } = setup()
    repository.accruals.push(overdueEstimate)
    repository.contractTypes.set(people.analyst, 'CLT')
    expect((await service.mine(analyst)).periods).toEqual([
      expect.objectContaining({ estimated: true, deadline: '2026-12-04', remainingDays: 30 }),
    ])
    const board = await service.board(peopleTeam, { scope: 'company' })
    expect(board.balancesDue).toContainEqual(
      expect.objectContaining({ personId: people.analyst, deadline: '2026-12-04', remainingDays: 30 }),
    )
    await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    const team = await service.board(manager, { scope: 'mine' })
    expect(team.pending.map((card) => card.estimatedBalance)).toEqual([true])
  })

  it('estimates the periods from the start date when payroll sent none', async () => {
    const { service } = setup()
    expect((await service.mine(manager)).periods).toEqual([
      expect.objectContaining({ estimated: true, deadline: '2027-01-05' }),
    ])
  })

  it('keeps the balance of a contractor but drops the labor deadlines and the warnings', async () => {
    const { service, repository } = setup()
    repository.accruals.push(overdueEstimate)
    repository.contractTypes.set(people.analyst, 'PJ')
    expect((await service.mine(analyst)).periods).toEqual([
      expect.objectContaining({ estimated: true, deadline: null, preferredBy: null, remainingDays: 30 }),
    ])
    expect((await service.ofPerson(manager, people.analyst)).periods).toEqual([
      expect.objectContaining({ deadline: null, remainingDays: 30 }),
    ])
    const board = await service.board(peopleTeam, { scope: 'company' })
    expect(board.balancesDue.map((balance) => balance.personId)).not.toContain(people.analyst)
    const request = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    expect(request.accrualPeriodId).toBe(overdueEstimate.id)
    const team = await service.board(manager, { scope: 'mine' })
    expect(team.pending.map((card) => card.estimatedBalance)).toEqual([true])
  })
})

describe('time off of one person', () => {
  it('shows a leader above the pending and approved time off of the person and the open periods', async () => {
    const { service } = setup()
    const pending = await service.request(analyst, {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    const approved = await service.request(analyst, {
      kind: 'day_off',
      startDate: '2026-12-24',
      endDate: '2026-12-24',
    })
    await service.decide(manager, approved.id, { approve: true })
    const declined = await service.request(analyst, {
      kind: 'day_off',
      startDate: '2027-02-01',
      endDate: '2027-02-01',
    })
    await service.decide(manager, declined.id, { approve: false })
    const ceo = as(people.ceo)
    const seen = await service.ofPerson(ceo, people.analyst)
    expect(seen.personId).toBe(people.analyst)
    expect(seen.requests).toEqual([
      {
        id: pending.id,
        kind: 'vacation',
        status: 'pending',
        startDate: '2027-01-04',
        endDate: '2027-01-08',
        days: 5,
      },
      {
        id: approved.id,
        kind: 'day_off',
        status: 'approved',
        startDate: '2026-12-24',
        endDate: '2026-12-24',
        days: 1,
      },
    ])
    expect(seen.periods).toEqual([
      expect.objectContaining({ acquiredFrom: '2025-02-10', deadline: '2027-02-09', remainingDays: 30 }),
    ])
    expect(Object.keys(seen.requests[0] ?? {})).not.toContain('requestedBy')
  })

  it('lets the person and the back office see it, and refuses a peer or an unknown person', async () => {
    const { service } = setup()
    expect(await code(service.ofPerson(analyst, people.analyst))).toBe('ok')
    expect(await code(service.ofPerson(peopleTeam, people.analyst))).toBe('ok')
    expect(await code(service.ofPerson(payroll, people.analyst))).toBe('ok')
    expect(await code(service.ofPerson(peer, people.analyst))).toBe('forbidden')
    expect(await code(service.ofPerson(analyst, people.manager))).toBe('forbidden')
    expect(await code(service.ofPerson(manager, people.director))).toBe('not_found')
  })
})

describe('payroll export', () => {
  it('writes approved time off as csv for the back office only', async () => {
    const { service } = setup()
    await service.record(peopleTeam, {
      personId: people.analyst,
      kind: 'vacation',
      startDate: '2026-12-21',
      endDate: '2026-12-30',
    })
    expect(await code(service.exportApproved(manager, '2026-12-01', '2026-12-31'))).toBe('forbidden')
    const csv = await service.exportApproved(payroll, '2026-12-01', '2026-12-31')
    expect(csv.split('\n')[0]).toBe('pessoa,email,tipo,inicio,fim,dias,aprovado_em')
    expect(csv.split('\n')[1]).toBe(
      'Davi Teste,davi.teste@example.com,férias,2026-12-21,2026-12-30,10,2026-12-15T15:00:00.000Z',
    )
  })
})

describe('time off to payroll', () => {
  it('lists approved time off until the back office marks it as sent to payroll', async () => {
    const { service } = setup()
    const taken = await service.record(peopleTeam, {
      personId: people.analyst,
      kind: 'vacation',
      startDate: '2026-12-21',
      endDate: '2026-12-30',
    })
    await service.request(analyst, { kind: 'day_off', startDate: '2026-12-31', endDate: '2026-12-31' })
    expect(await code(service.payroll(manager))).toBe('forbidden')
    expect(await code(service.markSentToPayroll(analyst, [taken.id]))).toBe('forbidden')
    expect(await service.payroll(payroll)).toEqual([
      {
        id: taken.id,
        person: { id: people.analyst, name: 'Davi Teste' },
        workEmail: 'davi.teste@example.com',
        kind: 'vacation',
        startDate: '2026-12-21',
        endDate: '2026-12-30',
        days: 10,
        decidedAt: '2026-12-15T15:00:00.000Z',
        sellDays: null,
        thirteenthAdvance: null,
      },
    ])
    const csv = await service.payrollCsv(payroll)
    expect(csv.split('\n')[0]).toBe(
      'pessoa,email,tipo,inicio,fim,dias,aprovado_em,vende_dias,adiantamento_13',
    )
    expect(csv.split('\n')[1]).toBe(
      'Davi Teste,davi.teste@example.com,férias,2026-12-21,2026-12-30,10,2026-12-15T15:00:00.000Z,,',
    )
    expect(await service.markSentToPayroll(payroll, [taken.id])).toEqual({ sent: 1 })
    expect(await service.payroll(payroll)).toEqual([])
    expect(await service.markSentToPayroll(payroll, [taken.id])).toEqual({ sent: 0 })
    expect(await code(service.payrollSent(manager))).toBe('forbidden')
    expect(await code(service.payrollSentCsv(analyst, '2026-12-15T15:00:00.000Z'))).toBe('forbidden')
    const [batch, ...older] = await service.payrollSent(payroll)
    expect(older).toEqual([])
    expect(batch).toMatchObject({
      sentBy: { id: people.payroll, name: 'Folha Teste' },
      items: [{ id: taken.id, person: { name: 'Davi Teste' }, days: 10 }],
    })
    expect(await service.payrollSentCsv(payroll, batch?.sentAt ?? '')).toBe(csv)
    expect(await service.payrollSentCsv(payroll, '2020-01-01T00:00:00.000Z')).toBeNull()
  })
})
