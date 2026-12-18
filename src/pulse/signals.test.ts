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
  composeReadings,
  directionOf,
  type GroupInput,
  type GroupMeans,
  gatherGroups,
  isSafeText,
  nameTokens,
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
