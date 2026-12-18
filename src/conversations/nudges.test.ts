import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { fixedLaunches, type Launch } from '../launches/store.js'
import { createTestVault } from '../security/testing.js'
import { createFakeSlackDirect, type FakeSlackDirect } from '../slack/testing.js'
import type { MeetingCalendar } from './calendar.js'
import { type ConversationsModule, createConversationsModule } from './index.js'

const person = (id: string, name: string, leaderId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2026-01-05',
  endDate: null,
})

describe.skipIf(!testDatabaseUrl)('one-on-one nudges from the calendar', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let sessions: SessionStore
  let vault: Awaited<ReturnType<typeof createTestVault>>
  let slack: FakeSlackDirect
  let clock = new Date('2027-03-01T12:00:00Z')
  let launch: Partial<Launch> = { enabled: false }
  let meetings = new Map<string, string>()
  let calendarCalls = 0

  const calendar: MeetingCalendar = {
    async lastMeetings(leaderEmail, reportEmails) {
      calendarCalls++
      return new Map(
        [...meetings].filter(
          ([email]) => reportEmails.includes(email) && leaderEmail === 'marcos@example.com',
        ),
      )
    },
  }

  const build = (): ConversationsModule =>
    createConversationsModule({
      pool,
      core,
      vault,
      gateway: createFakeGateway(),
      slack: { direct: slack },
      roles: sessions,
      baseUrl: 'https://people.example.com',
      launches: fixedLaunches({ one_on_one_nudges: launch }),
      calendar,
      agenda: { agendaOf: async () => ['PDI: 2 de 3 ações abertas', 'Como está a carga de trabalho'] },
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })

  const run = () => (build().notices as NonNullable<ConversationsModule['notices']>).runOnce()

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.manager, 'Marcos', people.ceo))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peer, 'Caio', people.manager))
    await core.upsertPerson({ ...person(people.recipient, 'Nina', people.manager), startDate: '2027-03-10' })
  })

  beforeEach(() => {
    slack = createFakeSlackDirect()
  })

  afterAll(async () => {
    await close()
  })

  it('stays quiet while Gente has not switched the nudges on', async () => {
    expect(await run()).toMatchObject({ calendar: 0 })
    expect(calendarCalls).toBe(0)
    expect(slack.sent).toEqual([])
  })

  it('nudges the leader once with an agenda for each report the calendar shows no 1:1 with', async () => {
    launch = { enabled: true, changedAt: '2027-03-01T10:00:00.000Z', changedBy: people.peopleTeam }
    meetings = new Map([
      ['bruna@example.com', '2027-01-10T15:00:00.000Z'],
      ['caio@example.com', '2027-02-20T15:00:00.000Z'],
    ])
    expect(await run()).toMatchObject({ calendar: 2 })
    expect(slack.sent.map((item) => item.email).sort()).toEqual(['ana@example.com', 'marcos@example.com'])
    expect(slack.sent.find((item) => item.email === 'ana@example.com')?.text).toContain(
      'um 1:1 com Marcos nos últimos 30 dias (não achei nenhum nos últimos meses)',
    )
    expect(slack.sent.find((item) => item.email === 'marcos@example.com')?.text).toBe(
      [
        'Não encontrei na sua agenda um 1:1 com Bruna nos últimos 30 dias (o último foi em 10/01). Que tal marcar um nesta semana? Uma pauta para começar:',
        '• PDI: 2 de 3 ações abertas',
        '• Como está a carga de trabalho',
        '<https://people.example.com/me/conversations|Ver suas conversas na Colmeia>',
      ].join('\n'),
    )
    const calls = calendarCalls
    expect(await run()).toMatchObject({ calendar: 0 })
    expect(calendarCalls).toBe(calls)
  })

  it('reads the calendar again the next day and nudges about the new gap only', async () => {
    clock = new Date('2027-03-25T12:00:00Z')
    meetings = new Map([['bruna@example.com', '2027-03-20T15:00:00.000Z']])
    const result = await run()
    expect(result).toMatchObject({ calendar: 1 })
    expect(slack.sent[0]?.text).toContain('com Caio nos últimos 30 dias (o último foi em 20/02)')
  })

  it('lets the meeting recorder replace the calendar once conversations arrive', async () => {
    clock = new Date('2027-05-01T12:00:00Z')
    await build().service.ingest({
      source: 'recorder',
      externalId: 'm-1',
      channel: 'meeting',
      startedAt: '2027-04-30T14:00:00Z',
      minutes: 30,
      participants: ['marcos@example.com', 'bruna@example.com'],
      findings: { conduct: [] },
    })
    expect(await run()).toMatchObject({ calendar: 0 })
  })
})
