import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import type { Launch } from '../launches/store.js'
import { createTestVault } from '../security/testing.js'
import { createFakeSlackDirect } from '../slack/testing.js'
import { CheckinStore, checkinQuestions, mondayOf, WeeklyCheckin } from './checkin.js'

type Group = { key: string; teamName: string | null; answered: number; means: Record<string, number> }

const person = (id: string, name: string): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId: null,
  status: 'active',
  startDate: '2026-01-05',
  endDate: null,
})

describe('the week of a check-in', () => {
  it('starts on Monday', () => {
    expect(mondayOf('2027-03-03')).toBe('2027-03-01')
    expect(mondayOf('2027-03-01')).toBe('2027-03-01')
    expect(mondayOf('2027-03-07')).toBe('2027-03-01')
  })
})

describe.skipIf(!testDatabaseUrl)('weekly emotional check-in', () => {
  let pool: Pool
  let close: () => Promise<void>
  let today = '2027-03-01'
  let launch: Partial<Launch> = { enabled: false }
  const means = new Map<string, Group[]>()
  const opened: { name: string; closesOn: string; questions: string[] }[] = []
  const slack = createFakeSlackDirect()
  let checkin: WeeklyCheckin

  const closeSurvey = (id: string) =>
    pool.query("UPDATE pulse_surveys SET status = 'closed' WHERE id = $1", [id])

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    await core.upsertPerson(person(people.peopleTeam, 'Lia'))
    checkin = new WeeklyCheckin({
      pulse: {
        today: () => today,
        async openCheckin(createdBy, name, questions, closesOn) {
          const id = randomUUID()
          await pool.query(
            `INSERT INTO pulse_surveys (id, kind, name, questions, opens_on, closes_on, status, created_by)
             VALUES ($1, 'pulse', $2, $3, $4, $5, 'open', $6)`,
            [id, name, JSON.stringify(questions), today, closesOn, createdBy],
          )
          opened.push({ name, closesOn, questions: questions.map((question) => question.key) })
          return id
        },
        async groupMeans(surveyId) {
          return means.get(surveyId) ?? []
        },
      },
      store: new CheckinStore(pool),
      launches: {
        get: async (key) => ({ key, enabled: false, changedBy: null, changedAt: null, ...launch }),
      },
      roles: { holders: async () => [people.peopleTeam] },
      core,
      direct: slack,
      baseUrl: 'https://people.example.com',
    })
  })

  afterAll(async () => {
    await close()
  })

  it('opens nothing while Gente has not switched it on', async () => {
    expect(await checkin.runOnce()).toEqual({ opened: null, alerts: 0 })
    expect(opened).toEqual([])
  })

  it('opens one short pulse a week, early in the week', async () => {
    launch = { enabled: true, changedBy: people.peopleTeam, changedAt: '2027-02-26T12:00:00.000Z' }
    today = '2027-03-04'
    expect((await checkin.runOnce()).opened).toBeNull()
    today = '2027-03-02'
    expect((await checkin.runOnce()).opened).not.toBeNull()
    expect(await checkin.runOnce()).toEqual({ opened: null, alerts: 0 })
    expect(opened).toEqual([
      {
        name: 'Check-in da semana 01/03',
        closesOn: '2027-03-05',
        questions: checkinQuestions.map((q) => q.key),
      },
    ])
  })

  it('alerts Gente once when a team drops against its recent weeks, never on a single week', async () => {
    const team = (mood: number, load: number): Group[] => [
      { key: 'company', teamName: null, answered: 20, means: { mood: 4, load: 4 } },
      { key: 'team-a', teamName: 'Produto', answered: 6, means: { mood, load } },
    ]
    const weeks: string[] = []
    for (const [index, day] of ['2027-03-08', '2027-03-15', '2027-03-22'].entries()) {
      today = day
      const id = (await checkin.runOnce()).opened as string
      weeks.push(id)
      means.set(id, index < 2 ? team(4.2, 4) : team(4.1, 3.2))
    }
    const first = (
      await pool.query<{ survey_id: string }>('SELECT survey_id FROM checkin_surveys ORDER BY week LIMIT 1')
    ).rows[0]?.survey_id as string
    means.set(first, team(4, 4))
    await closeSurvey(first)
    await closeSurvey(weeks[0] as string)
    expect((await checkin.runOnce()).alerts).toBe(0)
    await closeSurvey(weeks[1] as string)
    await closeSurvey(weeks[2] as string)
    expect((await checkin.runOnce()).alerts).toBe(1)
    expect(slack.sent).toEqual([
      expect.objectContaining({
        email: 'lia@example.com',
        text: expect.stringContaining(
          'O check-in da semana caiu no time Produto: carga de trabalho foi de 4,0 para 3,2 (de 1 a 5), com 6 respostas. Sugestão: a liderança revisa as prioridades',
        ),
      }),
    ])
    expect(await checkin.runOnce()).toMatchObject({ alerts: 0 })
    expect(slack.sent).toHaveLength(1)
  })
})
