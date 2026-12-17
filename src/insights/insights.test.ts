import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { Person, Team, Viewer } from '../core/types.js'
import {
  computeIndicators,
  type FunnelOpening,
  findFindings,
  type IndicatorInput,
  noteDue,
  stageFunnels,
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
    { key: 'leader', name: 'Conversa com líder' },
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
    leaders: 1,
    late: [],
    surveys: [],
    balances: [],
    ...overrides,
  }
}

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

  it('hides the exit type split below five exits', () => {
    const data = company()
    const types = new Map(data.salesExits.map((exit) => [exit.id, 'Pedido de demissão']))
    expect(computeIndicators(input({ ...data, exitTypes: types })).movement.exitTypes).toBeNull()
  })

  it('measures each stage of an opening', () => {
    const [screening, leader, offer] = stageFunnels(opening(randomUUID()), today)
    expect(screening).toMatchObject({ reached: 4, now: 0, medianDays: 2 })
    expect(leader).toMatchObject({ reached: 3, now: 2, stuck: 2, medianDays: 6 })
    expect(offer).toMatchObject({ reached: 1, now: 0 })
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
        late: [
          { leaderId: data.leader.id, personId: data.salesPeople[2]?.id as string, days: 40, limit: 30 },
        ],
      }),
    )
    expect(indicators.vacations).toEqual({ due: 2, soon: 1, unscheduled: 1 })
    expect(indicators.leadership).toMatchObject({ leadersLate: 1, peopleLate: 1, limitDays: 30 })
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
    const late = [
      { leaderId: data.leader.id, personId: data.salesPeople[0]?.id as string, days: 45, limit: 30 },
    ]
    const data2 = input({ ...data, balances, late, funnel: [opening(data.leader.id)] })
    const findings = findFindings(data2, computeIndicators(data2))
    expect(findings.map((finding) => finding.kind)).toEqual(['exits_up', 'opening_stuck', 'vacation_due'])
    expect(findings[0]).toMatchObject({
      status: 'proposed',
      action: { kind: 'nudge_leader', leader: { id: data.leader.id, name: 'Lia Moura' } },
      params: { team: 'Vendas', exits: 3, before: 0 },
    })
  })

  it('only informs when there is nothing to approve', () => {
    const data = { ...company(), funnel: [] }
    data.people = data.people.filter((item) => item.status !== 'offboarded')
    const late = [
      { leaderId: data.leader.id, personId: data.salesPeople[0]?.id as string, days: 45, limit: 30 },
    ]
    const data2 = input({ ...data, late })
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

  function service(
    slack: { userByEmail: ReturnType<typeof vi.fn>; direct: ReturnType<typeof vi.fn> } | null,
  ) {
    const data = company()
    const sources: InsightSources = {
      funnel: async () => [opening(data.leader.id)],
      lateContacts: async () => [],
      surveys: async () => [],
      balances: async () => [],
    }
    const now = () => new Date('2026-12-17T12:00:00.000Z')
    const record = vi.fn(async () => undefined)
    return {
      data,
      record,
      service: new InsightsService({
        core: {
          listPeople: async () => data.people,
          listTeams: async () => data.teams,
          readField: async () => null,
        },
        store: createMemoryInsightStore(now),
        sources,
        slack,
        actions: { record },
        baseUrl: 'https://colmeia.example.com',
        now,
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
})
