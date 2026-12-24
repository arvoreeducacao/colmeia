import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import type { Person, Team, Viewer } from '../core/types.js'
import { createInsightsApi } from './api.js'
import {
  computeIndicators,
  type Finding,
  type FunnelOpening,
  findFindings,
  type HiringPaceFacts,
  hiringPace,
  type IndicatorInput,
  movementTeams,
  type Note,
  noteDue,
  nudgeText,
  reconcileNote,
  stageFunnels,
  teamLabels,
  teamLevel,
  weekOf,
} from './model.js'
import { type InsightSources, InsightsError, InsightsService } from './service.js'
import { createMemoryInsightStore } from './store.js'

const today = '2026-12-17'

const team = (name: string, parentId: string | null = null, leadId: string | null = null): Team => ({
  id: randomUUID(),
  name,
  parentId,
  leadId,
})

const person = (input: Partial<Person> & { teamId: string | null }): Person => ({
  id: randomUUID(),
  name: `Pessoa ${Math.random().toString(36).slice(2, 7)}`,
  preferredName: null,
  workEmail: `${randomUUID()}@example.com`,
  positionId: null,
  leaderId: null,
  status: 'active',
  startDate: '2024-01-10',
  endDate: null,
  ...input,
})

function company() {
  const sales = team('Vendas')
  const tech = team('Tecnologia')
  const leader = person({ teamId: sales.id, name: 'Lia Moura', startDate: '2020-03-01' })
  sales.leadId = leader.id
  const salesPeople = Array.from({ length: 6 }, (_, index) =>
    person({ teamId: sales.id, leaderId: leader.id, startDate: index < 2 ? '2026-11-01' : '2023-05-02' }),
  )
  const salesExits = Array.from({ length: 3 }, () =>
    person({ teamId: sales.id, leaderId: leader.id, status: 'offboarded', endDate: '2026-11-20' }),
  )
  const techPeople = Array.from({ length: 5 }, () => person({ teamId: tech.id, startDate: '2019-02-01' }))
  const small = team('Jurídico')
  const lawyer = person({ teamId: small.id })
  return {
    teams: [sales, tech, small],
    leader,
    people: [leader, ...salesPeople, ...salesExits, ...techPeople, lawyer],
    sales,
    salesPeople,
    salesExits,
  }
}

const opening = (managerId: string): FunnelOpening => ({
  id: randomUUID(),
  title: 'SDR Júnior',
  team: 'Vendas',
  status: 'open',
  hiringManagerId: managerId,
  stages: [
    { key: 'screening', name: 'Triagem IA' },
    { key: 'leader', name: 'Conversa com líder', owner: 'leader' },
    { key: 'offer', name: 'Proposta' },
  ],
  applications: [
    {
      stage: 'leader',
      status: 'active',
      createdAt: '2026-12-01T12:00:00.000Z',
      moves: [{ from: 'screening', to: 'leader', at: '2026-12-03T12:00:00.000Z' }],
      hiredAt: null,
    },
    {
      stage: 'leader',
      status: 'active',
      createdAt: '2026-12-01T12:00:00.000Z',
      moves: [{ from: 'screening', to: 'leader', at: '2026-12-05T12:00:00.000Z' }],
      hiredAt: null,
    },
    {
      stage: 'screening',
      status: 'rejected',
      createdAt: '2026-12-02T12:00:00.000Z',
      moves: [],
      hiredAt: null,
    },
    {
      stage: 'offer',
      status: 'hired',
      createdAt: '2026-11-01T12:00:00.000Z',
      moves: [
        { from: 'screening', to: 'leader', at: '2026-11-03T12:00:00.000Z' },
        { from: 'leader', to: 'offer', at: '2026-11-09T12:00:00.000Z' },
      ],
      hiredAt: '2026-11-21T12:00:00.000Z',
    },
  ],
})

function input(overrides: Partial<IndicatorInput> = {}): IndicatorInput {
  const { teams, people, leader } = company()
  return {
    today,
    people,
    teams,
    exitTypes: null,
    funnel: [opening(leader.id)],
    pace: null,
    leaders: 1,
    overdue: null,
    surveys: [],
    balances: [],
    ...overrides,
  }
}

type ClosedOpening = HiringPaceFacts['openings'][number]

const closedOpening = (id: number, days: number, extra: Partial<ClosedOpening> = {}): ClosedOpening => ({
  id: String(id),
  title: `Vaga ${id}`,
  area: 'Tecnologia',
  seniority: null,
  workplace: null,
  openedAt: '2025-01-01T00:00:00.000Z',
  closedAt: new Date(Date.parse('2025-01-01T00:00:00.000Z') + days * 86_400_000).toISOString(),
  paused: false,
  ...extra,
})

const paceFacts = (
  openings: ClosedOpening[],
  replies: HiringPaceFacts['replies'] = { applications: 0, medianDays: null, slowDays: null },
): HiringPaceFacts => ({ openings, replies })

describe('hiring pace', () => {
  it('gives a median only to a group with enough openings', () => {
    const pace = hiringPace(
      paceFacts([
        ...[10, 20, 30, 40, 90].map((days, index) => closedOpening(index + 1, days)),
        ...[100, 200, 300, 400].map((days, index) => closedOpening(index + 6, days, { area: 'Dados' })),
        ...[5, 5, 5, 5, 5].map((days, index) => closedOpening(index + 10, days, { area: 'Finanças' })),
      ]),
    )
    expect(pace?.cuts).toEqual([
      {
        key: 'area',
        groups: [
          { name: 'Tecnologia', openings: 5, medianDays: 30 },
          { name: 'Finanças', openings: 5, medianDays: 5 },
          { name: 'Dados', openings: 4, medianDays: null },
        ],
      },
    ])
    expect(pace).toMatchObject({ openings: 14, medianDays: 25, reply: null })
  })

  it('lists the slowest openings and says which were paused', () => {
    const pace = hiringPace(
      paceFacts([10, 60, 20, 50, 30, 40].map((days, i) => closedOpening(i, days, { paused: days === 60 }))),
    )
    expect(pace?.slowest.map((opening) => opening.days)).toEqual([60, 50, 40, 30, 20])
    expect(pace?.slowest[0]).toMatchObject({ id: '1', paused: true, area: 'Tecnologia' })
  })

  it('hides the medians when there is too little to count', () => {
    const replies = { applications: 4, medianDays: 12, slowDays: 40 }
    expect(hiringPace(paceFacts([closedOpening(1, 10)], replies))).toMatchObject({
      openings: 1,
      medianDays: null,
      reply: null,
    })
    expect(hiringPace(paceFacts([closedOpening(1, 10)], { ...replies, applications: 5 }))?.reply).toEqual({
      applications: 5,
      medianDays: 12,
      slowDays: 40,
    })
    expect(hiringPace(paceFacts([]))).toBeNull()
    expect(hiringPace(null)).toBeNull()
  })
})

describe('people indicators', () => {
  it('counts headcount, admissions and exits in the window', () => {
    const indicators = computeIndicators(input())
    expect(indicators.headcount.now).toBe(13)
    expect(indicators.headcount.before).toBe(14)
    expect(indicators.movement.admissions).toBe(2)
    expect(indicators.movement.exits).toBe(3)
    expect(indicators.movement.previousExits).toBe(0)
  })

  it('shows only teams that cannot be read by subtraction', () => {
    const indicators = computeIndicators(input())
    expect(indicators.headcount.teams.map((item) => item.name)).toEqual(['Vendas'])
    expect(indicators.movement.teams.find((item) => item.name === 'Vendas')).toMatchObject({
      admissions: 2,
      exits: 3,
    })
  })

  it('opens a single company root into its areas', () => {
    const root = team('Empresa')
    const sales = team('Vendas', root.id)
    const tech = team('Tecnologia', root.id)
    const backend = team('Backend', tech.id)
    const people = [
      ...Array.from({ length: 6 }, () => person({ teamId: sales.id })),
      ...Array.from({ length: 3 }, () => person({ teamId: tech.id })),
      ...Array.from({ length: 3 }, () => person({ teamId: backend.id })),
      person({ teamId: sales.id, status: 'offboarded', endDate: '2026-11-20' }),
      person({ teamId: null, status: 'offboarded', endDate: '2026-11-21' }),
    ]
    expect(teamLevel([root, sales, tech, backend]).map((item) => item.name)).toEqual(['Vendas', 'Tecnologia'])
    const indicators = computeIndicators(input({ teams: [root, sales, tech, backend], people }))
    expect(indicators.headcount.teams.map((item) => [item.name, item.now])).toEqual([
      ['Tecnologia', 6],
      ['Vendas', 6],
    ])
    expect(indicators.movement.exits).toBe(2)
    expect(indicators.movement.teams.find((item) => item.name === 'Vendas')?.exits).toBe(1)
  })

  it('hides the exit type split below five exits', () => {
    const data = company()
    const types = new Map(data.salesExits.map((exit) => [exit.id, 'Pedido de demissão']))
    expect(computeIndicators(input({ ...data, exitTypes: types })).movement.exitTypes).toBeNull()
  })

  it('measures each stage of an opening', () => {
    const [screening, leader, offer] = stageFunnels(opening(randomUUID()), today)
    expect(screening).toMatchObject({ reached: 4, now: 0, medianDays: 2 })
    expect(leader).toMatchObject({ owner: 'leader', reached: 3, now: 2, stuck: 2, medianDays: 6 })
    expect(offer).toMatchObject({ owner: null, reached: 1, now: 0 })
  })

  it('counts vacation balances and leaders without a conversation', () => {
    const data = company()
    const indicators = computeIndicators(
      input({
        ...data,
        balances: [
          { personId: data.salesPeople[0]?.id as string, deadline: '2027-01-05', scheduled: false },
          { personId: data.salesPeople[1]?.id as string, deadline: '2027-03-01', scheduled: true },
        ],
        overdue: {
          limit: 15,
          contacts: [{ leaderId: data.leader.id, personId: data.salesPeople[2]?.id as string }],
        },
      }),
    )
    expect(indicators.vacations).toEqual({ due: 2, soon: 1, unscheduled: 1 })
    expect(indicators.leadership).toMatchObject({ leadersLate: 1, peopleLate: 1, limitDays: 15 })
  })
})

describe('weekly findings', () => {
  it('picks at most three findings, the heaviest first, with the leader to nudge', () => {
    const data = company()
    const balances = data.salesPeople.slice(0, 3).map((item) => ({
      personId: item.id,
      deadline: '2027-01-20',
      scheduled: false,
    }))
    const overdue = {
      limit: 30,
      contacts: [{ leaderId: data.leader.id, personId: data.salesPeople[0]?.id as string }],
    }
    const data2 = input({ ...data, balances, overdue, funnel: [opening(data.leader.id)] })
    const findings = findFindings(data2, computeIndicators(data2))
    expect(findings.map((finding) => finding.kind)).toEqual(['exits_up', 'opening_stuck', 'vacation_due'])
    expect(findings[0]).toMatchObject({
      status: 'proposed',
      action: { kind: 'nudge_leader', leader: { id: data.leader.id, name: 'Lia Moura' } },
      params: { team: 'Vendas', exits: 3, before: 0 },
    })
    expect(findings[2]?.params).toMatchObject({ count: 3, estimated: 0 })
    expect(nudgeText(findings[2] as NonNullable<(typeof findings)[2]>, 'https://x')).not.toContain('estimado')
  })

  it('tells the leader how many of the balances due are estimated', () => {
    const data = company()
    const balances = data.salesPeople.slice(0, 3).map((item, index) => ({
      personId: item.id,
      deadline: '2027-01-20',
      scheduled: false,
      estimated: index < 2,
    }))
    const data2 = input({ ...data, balances, funnel: [] })
    const due = findFindings(data2, computeIndicators(data2)).find(
      (finding) => finding.kind === 'vacation_due',
    )
    expect(due?.params).toMatchObject({ count: 3, estimated: 2 })
    expect(nudgeText(due as NonNullable<typeof due>, 'https://x')).toContain(
      '2 desses saldos são estimados: não vieram da folha e podem mudar.',
    )
    const one = input({
      ...data,
      balances: balances.map((item, index) => ({ ...item, estimated: index === 0 })),
      funnel: [],
    })
    const single = findFindings(one, computeIndicators(one)).find(
      (finding) => finding.kind === 'vacation_due',
    )
    expect(nudgeText(single as NonNullable<typeof single>, 'https://x')).toContain(
      'Um desses saldos é estimado',
    )
  })

  it('writes the message about one person or one application in the singular', () => {
    const finding = (kind: Finding['kind'], params: Finding['params']): Finding => ({
      id: `${kind}:x`,
      kind,
      params,
      action: { kind: 'nudge_leader', leader: { id: 'l', name: 'Lia Moura' } },
      status: 'proposed',
      decidedBy: null,
      decidedAt: null,
      sent: null,
      message: null,
    })
    const due = nudgeText(finding('vacation_due', { count: 1, days: 60, estimated: 1 }), 'https://x')
    expect(due).toContain('1 pessoa do seu time tem férias vencendo')
    expect(due).toContain('O saldo dela é estimado')
    expect(
      nudgeText(
        finding('opening_stuck', { count: 1, opening: 'SDR', stage: 'Triagem', days: 7 }),
        'https://x',
      ),
    ).toContain('1 candidatura da vaga SDR está parada em Triagem')
  })

  it('only informs when there is nothing to approve', () => {
    const data = { ...company(), funnel: [] }
    data.people = data.people.filter((item) => item.status !== 'offboarded')
    const overdue = {
      limit: 30,
      contacts: [{ leaderId: data.leader.id, personId: data.salesPeople[0]?.id as string }],
    }
    const data2 = input({ ...data, overdue })
    expect(findFindings(data2, computeIndicators(data2))).toEqual([
      expect.objectContaining({ kind: 'leaders_late', status: 'informed', action: null }),
    ])
  })

  it('writes a note once a week, from Monday', () => {
    expect(weekOf('2026-12-17')).toBe('2026-12-14')
    expect(noteDue(null, new Date())).toBe(true)
    expect(noteDue({ createdAt: '2026-12-15T10:00:00.000Z' }, new Date('2026-12-20T10:00:00.000Z'))).toBe(
      false,
    )
    expect(noteDue({ createdAt: '2026-12-15T10:00:00.000Z' }, new Date('2026-12-22T10:00:00.000Z'))).toBe(
      true,
    )
  })
})

describe('insights service', () => {
  const peopleTeam: Viewer = { personId: randomUUID(), roles: ['people_team'] }
  const systemReader: Viewer = { personId: '00000000-0000-0000-0000-000000000000', roles: ['people_team'] }

  function service(
    slack: { userByEmail: ReturnType<typeof vi.fn>; direct: ReturnType<typeof vi.fn> } | null,
    systemRead?: boolean,
  ) {
    const data = company()
    const sources: InsightSources = {
      funnel: async () => [opening(data.leader.id)],
      hiringPace: async () => paceFacts([]),
      overdueContacts: async () => ({ limit: 30, contacts: [] }),
      surveys: vi.fn(async () => []),
      balances: vi.fn(async () => []),
    }
    const now = () => new Date('2026-12-17T12:00:00.000Z')
    const record = vi.fn(async () => undefined)
    return {
      data,
      record,
      sources,
      service: new InsightsService({
        core: {
          listPeople: async () => data.people,
          listTeams: async () => data.teams,
          readFieldOfMany: async () => new Map(),
        },
        store: createMemoryInsightStore(now),
        sources,
        slack,
        actions: { record },
        baseUrl: 'https://colmeia.example.com',
        now,
        ...(systemRead === undefined
          ? {}
          : {
              launches: {
                get: async (key) => ({ key, enabled: systemRead, changedBy: null, changedAt: null }),
              },
              systemReader,
            }),
      }),
    }
  }

  it('lets only the people team read the indicators', async () => {
    const { service: insights } = service(null)
    await expect(insights.current({ personId: randomUUID(), roles: ['employee'] })).rejects.toBeInstanceOf(
      InsightsError,
    )
    const result = await insights.current(peopleTeam)
    expect(result.indicators.headcount.now).toBe(13)
    expect(result.note).toBeNull()
  })

  it('reuses the indicators for a minute instead of reading every source again', async () => {
    const { service: insights, sources } = service(null)
    await insights.current(peopleTeam)
    await insights.current(peopleTeam)
    expect(sources.surveys).toHaveBeenCalledTimes(1)
  })

  it('reads the exit type of everyone who left in one call', async () => {
    const data = company()
    const left = Array.from({ length: 6 }, (_, index) =>
      person({ teamId: data.sales.id, status: 'offboarded', endDate: `2026-11-1${index}` }),
    )
    const readFieldOfMany = vi.fn(
      async (_viewer: Viewer, ids: readonly string[]) => new Map(ids.map((id) => [id, null])),
    )
    const insights = new InsightsService({
      core: {
        listPeople: async () => [...data.people, ...left],
        listTeams: async () => data.teams,
        readFieldOfMany,
      },
      store: createMemoryInsightStore(() => new Date('2026-12-17T12:00:00.000Z')),
      sources: {
        funnel: async () => [],
        hiringPace: async () => Promise.reject(new Error('history unavailable')),
        overdueContacts: async () => ({ limit: 30, contacts: [] }),
        surveys: async () => [],
        balances: async () => [],
      },
      slack: null,
      baseUrl: 'https://colmeia.example.com',
      now: () => new Date('2026-12-17T12:00:00.000Z'),
    })
    await insights.current(peopleTeam)
    expect(readFieldOfMany).toHaveBeenCalledTimes(1)
    expect(readFieldOfMany.mock.calls[0]?.[1]).toEqual(expect.arrayContaining(left.map((item) => item.id)))
  })

  it('writes the weekly note once and sends nothing until the people team approves', async () => {
    const slack = {
      userByEmail: vi.fn(async () => 'U1'),
      direct: vi.fn(async () => ({ channel: 'D1', ts: '1' })),
    }
    const { service: insights, data } = service(slack)
    const note = await insights.writeNote()
    expect(note?.findings.map((finding) => finding.kind)).toEqual(['exits_up', 'opening_stuck'])
    expect(await insights.writeNote()).toBeNull()
    expect(slack.direct).not.toHaveBeenCalled()

    const approved = await insights.decide(peopleTeam, `exits_up:${data.sales.id}`, 'approve')
    expect(approved).toMatchObject({ status: 'approved', decidedBy: peopleTeam.personId, sent: true })
    expect(slack.userByEmail).toHaveBeenCalledWith(data.leader.workEmail.toLowerCase())
    expect(slack.direct.mock.calls[0]?.[1].text).toContain('3 saídas no Vendas')
    await expect(insights.decide(peopleTeam, `exits_up:${data.sales.id}`, 'approve')).rejects.toMatchObject({
      code: 'invalid_state',
    })
  })

  it('dismisses a finding without messaging anyone', async () => {
    const slack = {
      userByEmail: vi.fn(async () => 'U1'),
      direct: vi.fn(async () => ({ channel: 'D1', ts: '1' })),
    }
    const { service: insights } = service(slack)
    const note = await insights.writeNote()
    const stuck = note?.findings.find((finding) => finding.kind === 'opening_stuck')
    const dismissed = await insights.decide(peopleTeam, stuck?.id as string, 'dismiss')
    expect(dismissed).toMatchObject({ status: 'dismissed', sent: null })
    expect(slack.direct).not.toHaveBeenCalled()
  })

  it('sends the message as the people team edited it', async () => {
    const slack = {
      userByEmail: vi.fn(async () => 'U1'),
      direct: vi.fn(async () => ({ channel: 'D1', ts: '1' })),
    }
    const { service: insights, data } = service(slack)
    const note = await insights.writeNote()
    expect(note?.findings[0]?.message).toContain('https://colmeia.example.com/indicators')
    const approved = await insights.decide(
      peopleTeam,
      `exits_up:${data.sales.id}`,
      'approve',
      ' Oi, vamos conversar? ',
    )
    expect(slack.direct.mock.calls[0]?.[1].text).toBe('Oi, vamos conversar?')
    expect(approved.message).toBe('Oi, vamos conversar?')
  })

  it('brings a dismissed finding back and nothing else', async () => {
    const { service: insights, data } = service(null)
    await insights.writeNote()
    const id = `exits_up:${data.sales.id}`
    await expect(insights.undo(peopleTeam, id)).rejects.toMatchObject({ code: 'invalid_state' })
    await insights.decide(peopleTeam, id, 'dismiss')
    const back = await insights.undo(peopleTeam, id)
    expect(back).toMatchObject({ status: 'proposed', decidedBy: null, decidedAt: null, sent: null })
    expect(
      (await insights.current(peopleTeam)).note?.findings.find((finding) => finding.id === id)?.status,
    ).toBe('proposed')
    await expect(insights.undo({ personId: randomUUID(), roles: ['employee'] }, id)).rejects.toMatchObject({
      code: 'forbidden',
    })
  })

  it('writes the weekly note without reading climate or vacations', async () => {
    const { service: insights, sources } = service(null)
    await insights.writeNote()
    expect(sources.surveys).not.toHaveBeenCalled()
    expect(sources.balances).not.toHaveBeenCalled()
    await insights.current(peopleTeam)
    expect(sources.surveys).toHaveBeenCalledWith(peopleTeam)
    expect(sources.balances).toHaveBeenCalledWith(peopleTeam)
  })

  it('keeps climate and vacations out of the weekly note while the switch is off', async () => {
    const { service: insights, sources } = service(null, false)
    await insights.writeNote()
    expect(sources.surveys).not.toHaveBeenCalled()
    expect(sources.balances).not.toHaveBeenCalled()
  })

  it('reads climate response and vacation balances for the weekly note once Gente turns the switch on', async () => {
    const slack = {
      userByEmail: vi.fn(async () => 'U1'),
      direct: vi.fn(async () => ({ channel: 'D1', ts: '1' })),
    }
    const { service: insights, sources, data, record } = service(slack, true)
    vi.mocked(sources.surveys).mockResolvedValue([
      {
        id: 's1',
        name: 'Pulso de dezembro',
        status: 'open',
        closesOn: '2026-12-20',
        invited: 10,
        answered: 2,
      },
    ])
    vi.mocked(sources.balances).mockResolvedValue([
      { personId: data.salesPeople[0]?.id as string, deadline: '2027-01-10', scheduled: false },
    ])
    const note = await insights.writeNote()
    expect(sources.surveys).toHaveBeenCalledWith(systemReader)
    expect(sources.balances).toHaveBeenCalledWith(systemReader)
    expect(note?.findings.map((finding) => finding.kind)).toEqual([
      'exits_up',
      'opening_stuck',
      'vacation_due',
    ])
    expect(note?.findings.every((finding) => finding.status !== 'approved')).toBe(true)
    expect(slack.direct).not.toHaveBeenCalled()
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ output: expect.objectContaining({ systemRead: true }) }),
    )
  })

  it('answers dismiss, undo and an edited approval over http', async () => {
    const slack = {
      userByEmail: vi.fn(async () => 'U1'),
      direct: vi.fn(async () => ({ channel: 'D1', ts: '1' })),
    }
    const { service: insights, data } = service(slack)
    await insights.writeNote()
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', peopleTeam)
      await next()
    })
    app.route('/', createInsightsApi(insights))
    const path = `/findings/${encodeURIComponent(`exits_up:${data.sales.id}`)}`
    expect((await app.request(`${path}/undo`, { method: 'POST' })).status).toBe(409)
    expect((await app.request(`${path}/dismiss`, { method: 'POST' })).status).toBe(200)
    const undone = await app.request(`${path}/undo`, { method: 'POST' })
    expect(await undone.json()).toMatchObject({ status: 'proposed' })
    const approved = await app.request(`${path}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Texto editado' }),
    })
    expect(await approved.json()).toMatchObject({ status: 'approved', sent: true, message: 'Texto editado' })
    expect(slack.direct.mock.calls[0]?.[1].text).toBe('Texto editado')
  })
})

describe('team names on screen', () => {
  it('tells apart two areas with the same name by parent, then leader, then order', () => {
    const lead = (name: string) => person({ teamId: null, name })
    const ana = lead('Ana Prado')
    const bia = lead('Bia Lopes')
    const root = team('Empresa')
    const ops = team('Operação', root.id)
    const corp = team('Corporativo', root.id)
    const first = team('Institucional', ops.id)
    const second = team('Institucional', corp.id)
    expect([...teamLabels([first, second], [root, ops, corp, first, second], []).values()]).toEqual([
      'Institucional · Operação',
      'Institucional · Corporativo',
    ])
    const byLeader = [team('Institucional', root.id, ana.id), team('Institucional', root.id, bia.id)]
    expect([...teamLabels(byLeader, [root, ...byLeader], [ana, bia]).values()]).toEqual([
      'Institucional · Ana Prado',
      'Institucional · Bia Lopes',
    ])
    const plain = [team('Institucional', root.id), team('Institucional', root.id), team('Vendas', root.id)]
    expect([...teamLabels(plain, [root, ...plain], []).values()]).toEqual([
      'Institucional · 1',
      'Institucional · 2',
      'Vendas',
    ])
  })

  it('shows the disambiguated name in the teams table', () => {
    const root = team('Empresa')
    const first = team('Institucional', root.id)
    const second = team('Institucional', root.id)
    const people = [
      ...Array.from({ length: 6 }, () => person({ teamId: first.id })),
      ...Array.from({ length: 5 }, () => person({ teamId: second.id })),
    ]
    const indicators = computeIndicators(input({ teams: [root, first, second], people }))
    expect(indicators.headcount.teams.map((item) => item.name)).toEqual([
      'Institucional · 1',
      'Institucional · 2',
    ])
  })
})

describe('the weekly note against the current numbers', () => {
  it('names the company as the company, never by its root team', () => {
    const root = team('Árvore')
    const people = [
      ...Array.from({ length: 8 }, () => person({ teamId: root.id })),
      ...Array.from({ length: 3 }, () =>
        person({ teamId: root.id, status: 'offboarded', endDate: '2026-11-20' }),
      ),
    ]
    const data = input({ teams: [root], people, funnel: [] })
    const [finding] = findFindings(data, computeIndicators(data))
    expect(finding?.params).toMatchObject({ team: 'a empresa', scope: 'company', exits: 3 })
    expect(nudgeText(finding as NonNullable<typeof finding>, 'https://x')).toContain('3 saídas na empresa')
  })

  it('drops a finding about a team the page no longer shows and refreshes changed figures', () => {
    const data = input()
    const indicators = computeIndicators(data)
    const teams = movementTeams(data)
    const sales = teams.find((item) => item.name === 'Vendas') as (typeof teams)[number]
    const base = {
      action: null,
      decidedBy: null,
      decidedAt: null,
      sent: null,
      message: null,
    }
    const note: Note = {
      id: 'note',
      week: '2026-12-14',
      createdAt: '2026-12-14T12:00:00.000Z',
      findings: [
        {
          ...base,
          id: 'exits_up:old-root',
          kind: 'exits_up',
          params: { team: 'Árvore', exits: 17, before: 9, days: 90 },
          status: 'informed',
        },
        {
          ...base,
          id: `exits_up:${sales.id}`,
          kind: 'exits_up',
          params: { team: 'Vendas', exits: 2, before: 0, days: 90 },
          action: { kind: 'nudge_leader', leader: { id: 'l', name: 'Lia Moura' } },
          message: 'texto antigo com 2 saídas',
          status: 'proposed',
        },
        {
          ...base,
          id: 'vacation_due:waiting',
          kind: 'vacation_due',
          params: { count: 1, days: 60 },
          action: { kind: 'nudge_leader', leader: { id: 'l', name: 'Lia Moura' } },
          message: 'texto antigo',
          status: 'proposed',
        },
        {
          ...base,
          id: 'exits_up:sent-before',
          kind: 'exits_up',
          params: { team: 'Antigo', exits: 4, before: 1, days: 90 },
          status: 'approved',
          message: 'mandado',
        },
      ],
    }
    const result = reconcileNote(
      note,
      indicators,
      teams,
      (finding) => `novo ${finding.params.exits ?? finding.params.count}`,
    )
    expect(result.findings.map((finding) => finding.id)).toEqual([
      `exits_up:${sales.id}`,
      'vacation_due:waiting',
      'exits_up:sent-before',
    ])
    expect(result.findings[1]?.message).toBe('novo 1')
    expect(result.findings[0]).toMatchObject({
      params: { team: 'Vendas', scope: 'team', exits: 3, before: 0 },
      message: 'novo 3',
    })
    expect(result.findings[2]?.message).toBe('mandado')
  })
})
