import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import type { Launch } from '../launches/store.js'
import { createTestVault } from '../security/testing.js'
import { createFakeSlackDirect } from '../slack/testing.js'
import type { Question } from './model.js'
import {
  ClimateReadingStore,
  ClimateSignals,
  type ConversationRecord,
  companyRoot,
  composeReadings,
  conversationGroups,
  directionOf,
  type GroupInput,
  type GroupMeans,
  gatherGroups,
  isSafeText,
  leadersOnRepeatedNames,
  nameTokens,
  teamLeaders,
  withoutCompanyRoot,
  withoutRepeats,
} from './signals.js'

const sales = '00000000-0000-4000-8000-0000000000a1'
const care = '00000000-0000-4000-8000-0000000000a2'

const means = (
  key: string,
  teamName: string | null,
  answered: number,
  mood: number,
  load: number,
): GroupMeans => ({
  key,
  teamName,
  answered,
  means: { mood, load },
})

const surveyQuestions: Question[] = [
  { key: 'leader_support', kind: 'scale', topic: 'Liderança', text: 'Minha liderança me apoia.' },
  { key: 'enps', kind: 'nps', topic: 'Recomendação', text: 'De 0 a 10?' },
]

describe('which groups the climate reading shows', () => {
  it('keeps only groups with five people or more', () => {
    const groups = gatherGroups({
      checkin: {
        current: [
          means('company', null, 12, 3.5, 3.4),
          means(sales, 'Vendas', 7, 2.9, 3),
          means(care, 'Atendimento', 4, 4, 4),
        ],
        earlier: [[means('company', null, 11, 3.6, 3.5), means(sales, 'Vendas', 7, 3.8, 3.4)]],
      },
      survey: null,
    })
    expect(groups.map((group) => group.key)).toEqual(['company', sales])
  })

  it('compares the survey with the company and leaves out nps questions', () => {
    const [company, team] = gatherGroups({
      checkin: null,
      survey: {
        name: 'Clima 2027',
        questions: surveyQuestions,
        groups: [
          { key: 'company', teamName: null, answered: 20, means: { leader_support: 4, enps: 9 } },
          { key: sales, teamName: 'Vendas', answered: 6, means: { leader_support: 3.2, enps: 2 } },
        ],
        themes: [
          { key: sales, answers: 6, themes: [{ title: 'Metas apertadas', tone: 'negative', answers: 4 }] },
          { key: care, answers: 3, themes: [{ title: 'Escala', tone: 'negative', answers: 3 }] },
        ],
      },
    })
    expect(company?.signals[0]).toMatchObject({ current: 4, previous: null })
    expect(team?.signals[0]).toMatchObject({ source: 'survey', current: 3.2, previous: 4 })
    expect(team?.themes.map((theme) => theme.title)).toEqual(['Metas apertadas'])
  })

  it('reads the direction from the largest shift', () => {
    const signal = (current: number, previous: number | null) => ({
      source: 'checkin' as const,
      topic: 'Bem-estar',
      current,
      previous,
      answers: 6,
    })
    expect(directionOf([signal(3, 3.6), signal(4.2, 3.5)])).toBe('worse')
    expect(directionOf([signal(4.1, 3.5)])).toBe('better')
    expect(directionOf([signal(3.4, 3.6), signal(3, null)])).toBe('steady')
  })
})

describe('what meetings add to the climate reading', () => {
  const teams = [
    { id: sales, name: 'Vendas', parentId: null },
    { id: care, name: 'Atendimento', parentId: null },
  ]
  const record = (
    teamId: string,
    heldOn: string,
    sentiment: number,
    participantIds: string[],
    themes: string[] = [],
  ): ConversationRecord => ({ teamId, heldOn, sentiment, themes, participantIds })

  it('counts a team only when five different people took part in its meetings', () => {
    const records = [
      record(sales, '2027-03-01', 2, ['a', 'b'], ['carga de trabalho']),
      record(sales, '2027-02-25', 3, ['a', 'c', 'd', 'e'], ['carga de trabalho', 'prioridades confusas']),
      record(sales, '2027-02-01', 4, ['a', 'b', 'c', 'd', 'e']),
      record(care, '2027-03-01', 5, ['f', 'g', 'h', 'i', 'j']),
    ]
    const groups = conversationGroups({ teams, records, today: '2027-03-03' })
    const salesGroup = groups.find((group) => group.key === sales)
    expect(salesGroup).toMatchObject({
      teamName: 'Vendas',
      people: 5,
      signal: { source: 'conversations', topic: 'Conversas', current: 2.5, previous: 4, answers: 5 },
      themes: [{ title: 'carga de trabalho', tone: 'negative', answers: 2 }],
    })
    expect(groups.find((group) => group.key === care)?.people).toBe(5)
    expect(groups.find((group) => group.key === 'company')?.people).toBe(10)
  })

  it('hides a team below five people and the team whose share could be worked out from the company', () => {
    const records = [
      record(sales, '2027-03-01', 2, ['a', 'b', 'c', 'd', 'e']),
      record(care, '2027-03-01', 5, ['f', 'g', 'h']),
    ]
    const groups = conversationGroups({ teams, records, today: '2027-03-03' })
    expect(groups.map((group) => group.key)).toEqual(['company'])
    expect(groups[0]?.people).toBe(8)
  })

  it('leaves the previous value empty when fewer than five people met before', () => {
    const records = [
      record(sales, '2027-03-02', 3, ['a', 'b', 'c', 'd', 'e']),
      record(sales, '2027-02-05', 4, ['a', 'b']),
    ]
    const [group] = conversationGroups({ teams, records, today: '2027-03-03' })
    expect(group?.signal.previous).toBeNull()
  })

  it('joins the meeting signal with the check-in of the same team', () => {
    const conversations = conversationGroups({
      teams,
      records: [record(sales, '2027-03-02', 2, ['a', 'b', 'c', 'd', 'e'], ['prazo curto'])],
      today: '2027-03-03',
    })
    const groups = gatherGroups({
      checkin: { current: [means(sales, 'Vendas', 6, 3.9, 3.5)], earlier: [] },
      survey: null,
      conversations,
    })
    expect(groups.find((group) => group.key === sales)?.signals.map((signal) => signal.source)).toEqual([
      'checkin',
      'checkin',
      'conversations',
    ])
  })
})

describe('groups the reading would repeat', () => {
  const root = { id: 'root', parentId: null }
  const careTeam = { id: 'care', parentId: 'root' }
  const careInner = { id: 'care-inner', parentId: 'care' }
  const careCore = { id: 'care-core', parentId: 'care-inner' }
  const ops = { id: 'ops', parentId: 'root' }
  const teams = [root, careTeam, careInner, careCore, ops]
  const signal = (current: number, previous: number | null = null) => ({
    source: 'conversations' as const,
    topic: 'Conversas',
    current,
    previous,
    answers: 6,
  })
  const group = (key: string, people: number, signals = [signal(3)]) => ({ key, people, signals })

  it('treats a single top team with teams below it as the company itself', () => {
    expect(companyRoot(teams)).toBe('root')
    expect(companyRoot([root, { id: 'other', parentId: null }])).toBeNull()
    expect(companyRoot([root])).toBeNull()
    expect(withoutCompanyRoot(teams).map((team) => team.id)).toEqual([
      'care',
      'care-inner',
      'care-core',
      'ops',
    ])
  })

  it('drops the top team that repeats the company and a team with the same people and numbers as the one above', () => {
    const groups = [
      group('company', 20, [signal(3.1, 3.1), signal(4)]),
      group('root', 20, [signal(3.1, 3.1), signal(3)]),
      group('care', 12, [signal(3.5)]),
      group('care-inner', 7, [signal(3.7)]),
      group('care-core', 7, [signal(3.7)]),
      group('ops', 8, [signal(2.9)]),
    ]
    expect(withoutRepeats(groups, teams).map((item) => item.key)).toEqual([
      'company',
      'care',
      'care-inner',
      'ops',
    ])
  })

  it('names the leader only where two groups share a team name', () => {
    const leaders = teamLeaders(
      [
        { id: 'p-lia', name: 'Lia Prado', preferredName: null, status: 'active' },
        { id: 'p-davi', name: 'Davi Rocha', preferredName: 'Davi', status: 'active' },
        { id: 'p-gone', name: 'Rui Teles', preferredName: null, status: 'offboarded' },
      ],
      [
        { id: 'care', leadId: 'p-lia' },
        { id: 'care-inner', leadId: 'p-davi' },
        { id: 'ops', leadId: 'p-gone' },
      ],
    )
    expect(leaders.get('ops')).toBeUndefined()
    const named = leadersOnRepeatedNames(
      [
        { key: 'care', teamName: 'Atendimento', leader: null },
        { key: 'care-inner', teamName: 'Atendimento', leader: null },
        { key: 'ops', teamName: 'Operações', leader: null },
      ],
      new Map([...leaders, ['ops', { id: 'p-x', name: 'Someone' }]]),
    )
    expect(named.map((group) => group.leader?.name ?? null)).toEqual(['Lia Prado', 'Davi', null])
  })

  it('keeps a team with the same size as the one above when its numbers differ', () => {
    const groups = [
      group('company', 12),
      group('care', 7, [signal(3.5)]),
      group('care-inner', 7, [signal(3.1)]),
    ]
    expect(withoutRepeats(groups, teams).map((item) => item.key)).toEqual(['company', 'care', 'care-inner'])
  })
})

describe('what the reading may say', () => {
  const crew = [
    { name: 'Marina Teles', preferredName: null },
    { name: 'Rafael de Souza', preferredName: 'Rafa' },
  ]

  it('refuses names, quotes and group labels', () => {
    const tokens = nameTokens(crew)
    expect(tokens).toEqual(expect.arrayContaining(['marina', 'teles', 'rafael', 'souza', 'rafa']))
    expect(tokens).not.toContain('de')
    expect(isSafeText('O time sente a carga alta.', tokens, ['G1'])).toBe(true)
    expect(isSafeText('A Marina comentou que a carga está alta.', tokens, ['G1'])).toBe(false)
    expect(isSafeText('Alguém disse "não aguento mais".', tokens, ['G1'])).toBe(false)
    expect(isSafeText('O G1 caiu.', tokens, ['G1'])).toBe(false)
  })

  it('falls back to plain text when the model writes something unsafe', () => {
    const group: GroupInput = {
      key: sales,
      teamName: 'Vendas',
      people: 7,
      signals: [{ source: 'checkin', topic: 'Bem-estar', current: 2.9, previous: 3.8, answers: 7 }],
      themes: [{ title: 'Metas apertadas', tone: 'negative', answers: 4 }],
    }
    const [reading] = composeReadings({
      groups: [group],
      writing: {
        groups: [
          {
            label: 'G1',
            summary: 'Marina está sobrecarregada.',
            themes: ['Fala da Rafa', 'Carga alta'],
            action: 'Conversar com "o time".',
            message: 'Oi Rafa, a Marina disse que está cansada.',
          },
        ],
      },
      people: crew,
      leaders: new Map([[sales, { id: people.manager, name: 'Rafa' }]]),
      newId: () => 'g-1',
    })
    const text = [reading?.summary, reading?.action, reading?.message, ...(reading?.themes ?? [])].join(' ')
    expect(text).not.toMatch(/Marina|Rafa|"/)
    expect(reading).toMatchObject({ direction: 'worse', status: 'proposed', themes: ['Carga alta'] })
  })

  it('only proposes a message when the group gets worse and has a leader', () => {
    const steady: GroupInput = {
      key: care,
      teamName: 'Atendimento',
      people: 6,
      signals: [{ source: 'checkin', topic: 'Bem-estar', current: 3.9, previous: 3.8, answers: 6 }],
      themes: [],
    }
    const [reading] = composeReadings({ groups: [steady], writing: null, people: [], leaders: new Map() })
    expect(reading).toMatchObject({ direction: 'steady', status: 'informed', message: null, leader: null })
  })
})

const person = (id: string, name: string, teamId: string | null = null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId,
  leaderId: null,
  status: 'active',
  startDate: '2026-01-05',
  endDate: null,
})

describe.skipIf(!testDatabaseUrl)('the weekly climate reading', () => {
  let pool: Pool
  let close: () => Promise<void>
  let launch: Partial<Launch> = { enabled: false }
  const slack = createFakeSlackDirect()
  const gateway = createFakeGateway()
  let signals: ClimateSignals
  let checkinId = ''
  const gente: Viewer = { personId: people.peopleTeam, roles: ['people_team'] } as Viewer
  const leader: Viewer = { personId: people.manager, roles: ['leader'] } as Viewer

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    await core.upsertPerson(person(people.peopleTeam, 'Lia'))
    await core.upsertPerson(person(people.manager, 'Bruno'))
    await core.upsertTeam({ id: sales, name: 'Vendas', parentId: null, leadId: people.manager })
    const ids = ['00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2']
    for (const [index, id] of ids.entries()) {
      await pool.query(
        `INSERT INTO pulse_surveys (id, kind, name, questions, opens_on, closes_on, status, created_by)
         VALUES ($1, 'pulse', $2, '[]', $3, $3, 'closed', $4)`,
        [id, `Check-in ${index}`, `2027-02-${15 + index * 7}`, people.peopleTeam],
      )
      await pool.query('INSERT INTO checkin_surveys (survey_id, week) VALUES ($1, $2)', [
        id,
        `2027-02-${15 + index * 7}`,
      ])
    }
    checkinId = ids[1] as string
    gateway.answer('pulse.climate_signals', (call: { prompt: string }) => {
      expect(call.prompt).not.toMatch(/Vendas|Bruno|Lia/)
      return {
        groups: [
          {
            label: 'G1',
            summary: 'O bem-estar caiu nas últimas semanas.',
            themes: ['Carga alta'],
            action: 'Gente conversa com a liderança nesta semana.',
            message: 'Oi! O bem-estar do time caiu. Vamos conversar?',
          },
        ],
      }
    })
    signals = new ClimateSignals({
      pulse: {
        today: () => '2027-03-03',
        groupMeans: async (id) =>
          id === checkinId
            ? [means(sales, 'Vendas', 6, 2.8, 3.4), means(care, 'Atendimento', 3, 1, 1)]
            : [means(sales, 'Vendas', 6, 3.9, 3.5)],
        groupThemes: async () => [],
      },
      store: new ClimateReadingStore(pool),
      launches: {
        get: async (key) => ({ key, enabled: false, changedBy: null, changedAt: null, ...launch }),
      },
      core,
      gateway,
      actions: new AgentActionLog(pool),
      direct: slack,
      now: () => new Date('2027-03-03T12:00:00Z'),
    })
  })

  afterAll(async () => {
    await close()
  })

  it('reads nothing while Gente has not switched it on', async () => {
    expect(await signals.runOnce()).toBeNull()
    expect(gateway.calls).toHaveLength(0)
    expect((await signals.view(gente)).enabled).toBe(false)
  })

  it('writes one reading per week without names', async () => {
    launch = { enabled: true, changedBy: people.peopleTeam }
    const reading = await signals.runOnce()
    expect(reading?.week).toBe('2027-03-01')
    expect(reading?.groups).toHaveLength(1)
    expect(reading?.groups[0]).toMatchObject({
      teamName: 'Vendas',
      direction: 'worse',
      status: 'proposed',
      leader: { id: people.manager, name: 'Bruno' },
    })
    expect(await signals.runOnce()).toBeNull()
  })

  it('shows the reading and the sources only to Gente', async () => {
    await expect(signals.view(leader)).rejects.toMatchObject({ code: 'forbidden' })
    const view = await signals.view(gente)
    expect(view.sources).toEqual([
      { source: 'survey', connected: false },
      { source: 'checkin', connected: true },
      { source: 'conversations', connected: false },
      { source: 'slack', connected: false },
    ])
    const team = await pool.query<{ id: string }>('SELECT id FROM teams LIMIT 1')
    for (const [index, ids] of [[people.manager, people.peopleTeam]].entries()) {
      const conversationId = `00000000-0000-4000-8000-0000000000d${index + 1}`
      await pool.query(
        `INSERT INTO conversations (id, source, external_id, channel, kind, participant_ids, held_at)
         VALUES ($1, 'recorder', $2, 'meeting', 'other', $3, '2027-03-02T13:00:00Z')`,
        [conversationId, `m-${index}`, ids],
      )
      await pool.query(
        `INSERT INTO conversation_climate (conversation_id, team_id, held_on, kind, sentiment, themes)
         VALUES ($1, $2, '2027-03-02', 'other', 3, '{}')`,
        [conversationId, team.rows[0]?.id ?? null],
      )
    }
    expect((await signals.view(gente)).sources).toContainEqual({ source: 'conversations', connected: true })
  })

  it('sends the message to the leader only after Gente approves', async () => {
    const view = await signals.view(gente)
    const group = view.reading?.groups[0]
    expect(slack.sent).toHaveLength(0)
    const decided = await signals.decide(gente, group?.id as string, 'approve', 'Oi, Bruno! Vamos conversar?')
    expect(decided).toMatchObject({ status: 'approved', message: 'Oi, Bruno! Vamos conversar?' })
    expect(slack.sent).toHaveLength(1)
    await expect(signals.decide(gente, group?.id as string, 'dismiss')).rejects.toMatchObject({
      code: 'invalid_state',
    })
  })
})
