import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway, type FakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { fixedLaunches } from '../launches/store.js'
import { ReadAudit } from '../security/audit.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import type { CalendarOneOnOne } from './calendar.js'
import { type ConversationsModule, createConversationsModule } from './index.js'
import { feedbackContext, presenceOf } from './reader.js'
import { meetingRubric } from './service.js'
import type { RubricVersion } from './store.js'

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
  roleGrants: {},
}

const token = 'recorder-token-'.padEnd(40, 'x')

const person = (id: string, name: string, leaderId: string | null, startDate = '2026-01-05'): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate,
  endDate: null,
})

describe('context of a feedback', () => {
  const lines = Array.from(
    { length: 120 },
    (_, index) => `[${String(index).padStart(2, '0')}:00] Ana: fala ${index}`,
  )
  lines[80] = '[80:00] Ana: Rafa, aqui achei muito texto, complexo de achar uma atividade.'
  const transcript = lines.join('\n')

  it('takes the lines around the quote, not only the quote', () => {
    const context = feedbackContext(
      transcript,
      'Rafa, achei muito texto. Complexo de achar uma atividade.',
      null,
    )
    expect(context).toContain('fala 40')
    expect(context).toContain('muito texto')
    expect(context).toContain('fala 95')
    expect(context).not.toContain('fala 39\n')
    expect(context).not.toContain('fala 96')
  })

  it('falls back to the second of the feedback when the quote is paraphrased', () => {
    const context = feedbackContext(transcript, 'outra coisa', 20 * 60)
    expect(context).toContain('fala 20')
    expect(context).not.toContain('fala 36')
  })
})

describe('presence of the receiver', () => {
  const transcript = [
    '[00:10] Ana <ana@example.com>: Vamos alinhar o que dizer para a Bia.',
    '[04:00] Rafa <rafa@example.com>: Ela entra às dez.',
    '[12:30] Bia <bia@example.com>: Oi, cheguei. <risos>: tudo bem?',
    '[13:05] Bia <bia@example.com>: Vamos lá.',
  ].join('\n')

  it('says when the receiver starts to speak', () => {
    expect(presenceOf(transcript, 'Bia@example.com')).toBe(
      'the receiver speaks 2 times, first at 12:30 and last at 13:05',
    )
  })

  it('says when the receiver never speaks', () => {
    expect(presenceOf(transcript, 'caio@example.com')).toBe('the receiver never speaks in this conversation')
  })

  it('says nothing when the lines carry no verified identity', () => {
    expect(presenceOf('Ana: oi\nBia: oi', 'bia@example.com')).toBeNull()
  })
})

describe('rubric of a meeting', () => {
  const version = (number: number, effectiveFrom: string | null): RubricVersion =>
    ({
      version: number,
      publishedAt: effectiveFrom ? `${effectiveFrom}T00:00:00Z` : null,
      effectiveFrom,
    }) as RubricVersion
  const versions = [version(3, null), version(2, '2027-04-01'), version(1, '2027-03-02')]

  it('scores a meeting held before the first rubric with the first one published', () => {
    expect(meetingRubric(versions, '2027-01-10')?.version).toBe(1)
  })

  it('keeps each later meeting on the rubric in effect that day', () => {
    expect(meetingRubric(versions, '2027-03-20')?.version).toBe(1)
    expect(meetingRubric(versions, '2027-04-02')?.version).toBe(2)
  })

  it('leaves the meeting unscored while nothing is published', () => {
    expect(meetingRubric([version(1, null)], '2027-01-10')).toBeNull()
  })
})

describe.skipIf(!testDatabaseUrl)('conversation signals', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let gateway: FakeGateway
  let conversations: ConversationsModule
  let app: ReturnType<typeof createApp>
  let clock = new Date('2027-03-01T12:00:00Z')
  let sessions: SessionStore
  let calendarItems: CalendarOneOnOne[] = []
  const cookies = new Map<string, string>()
  const signIn = async (...ids: string[]) => {
    for (const id of ids) cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
  }

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  const hook = async (method: string, path: string, body?: unknown, bearer: string | null = token) => {
    const response = await app.request(`/hooks/conversations${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    core = new CoreStore(pool, await createTestVault(pool))
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.director, 'Diana', people.ceo))
    await core.upsertPerson(person(people.manager, 'Marcos', people.director))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peer, 'Caio', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    await core.upsertPerson(person(people.admin, 'Otto', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.admin, 'admin')
    await sessions.grantRole(people.admin, 'listening_recipient')
    await signIn(
      people.director,
      people.manager,
      people.analyst,
      people.peer,
      people.peopleTeam,
      people.admin,
    )
    gateway = createFakeGateway({ conversations_check_feedback: { act: 'given' } })
    conversations = createConversationsModule({
      pool,
      core,
      vault: await createTestVault(pool),
      gateway,
      inboundToken: token,
      launches: fixedLaunches({ feedback_confirmation: { enabled: false } }),
      calendar: {
        lastMeetings: async () => new Map(),
        oneOnOnes: async () => calendarItems,
      },
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    app = createApp({ config, core, sessions, conversations })
  })

  afterAll(async () => {
    await close()
  })

  it('starts with the starter rubric as a draft the people team approves', async () => {
    expect(await conversations.seedStarter()).toBe(true)
    expect(await conversations.seedStarter()).toBe(false)
    const before = await call(people.manager, 'GET', '/api/conversations/rubric')
    expect(before.body).toMatchObject({ current: null, draft: { version: 1, source: 'starter' } })
    expect((await call(people.manager, 'POST', '/api/conversations/rubric/publish')).status).toBe(403)
    const published = await call(people.peopleTeam, 'POST', '/api/conversations/rubric/publish')
    expect(published.body).toMatchObject({
      version: 1,
      effectiveFrom: '2027-03-02',
      publishedBy: people.peopleTeam,
    })
    expect((await call(people.peopleTeam, 'POST', '/api/conversations/rubric/publish')).status).toBe(409)
    expect((await hook('GET', '/rubric')).status).toBe(404)
    clock = new Date('2027-03-02T12:00:00Z')
    const rubric = await hook('GET', '/rubric')
    expect(rubric.body.version).toBe(1)
    expect(rubric.body.definition.parts.one_on_one.criteria.map((item: { key: string }) => item.key)).toEqual(
      ['result', 'agreement', 'attention', 'agenda'],
    )
  })

  it('refuses a recorder without the token', async () => {
    expect((await hook('GET', '/rubric', undefined, null)).status).toBe(401)
    expect((await hook('GET', '/rubric', undefined, 'wrong')).status).toBe(401)
  })

  it('stores the findings of a one-on-one sealed, scores it and writes the timeline', async () => {
    const stored = await hook('POST', '', {
      source: 'recorder',
      externalId: 'meeting-1',
      startedAt: '2027-03-02T14:00:00Z',
      minutes: 32,
      participants: ['marcos@example.com', 'Bruna@example.com', 'guest@outside.org'],
      link: 'https://recorder.example.org/meetings/1',
      findings: {
        criteria: [
          { key: 'result', met: true, at: 252, note: 'Falou da meta do mês' },
          { key: 'agreement', met: false },
          { key: 'attention', met: true, at: 700 },
          { key: 'agenda', met: true, at: 30 },
          { key: 'invented', met: true },
        ],
        feedbacks: [
          {
            from: 'marcos@example.com',
            to: 'bruna@example.com',
            at: 900,
            quote: 'Na ligação de terça você contornou o preço sem desconto. Faz igual na próxima.',
            criteria: [
              { key: 'example', met: true },
              { key: 'next_step', met: true },
            ],
          },
        ],
        agreements: ['Bruna manda a proposta até sexta'],
      },
    })
    expect(stored).toMatchObject({ status: 200, body: { status: 'stored', kind: 'one_on_one' } })
    const again = await hook('POST', '', {
      source: 'recorder',
      externalId: 'meeting-1',
      startedAt: '2027-03-02T14:00:00Z',
      minutes: 32,
      participants: ['marcos@example.com', 'bruna@example.com'],
      link: 'https://recorder.example.org/meetings/1',
      findings: {
        criteria: [
          { key: 'result', met: true, at: 252, note: 'Falou da meta do mês' },
          { key: 'agreement', met: false },
          { key: 'attention', met: true, at: 700 },
          { key: 'agenda', met: true, at: 30 },
        ],
        feedbacks: [
          {
            from: 'marcos@example.com',
            to: 'bruna@example.com',
            at: 900,
            quote: 'Na ligação de terça você contornou o preço sem desconto. Faz igual na próxima.',
            criteria: [
              { key: 'example', met: true },
              { key: 'next_step', met: true },
            ],
          },
        ],
        agreements: ['Bruna manda a proposta até sexta'],
      },
    })
    expect(again.body.id).toBe(stored.body.id)
    const { rows } = await pool.query<{ signals: string; participant_ids: string[] }>(
      'SELECT signals, participant_ids FROM conversations',
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.signals.startsWith('enx1.')).toBe(true)
    expect(rows[0]?.signals).not.toContain('meta')
    const feedbacks = await pool.query<{ content: string }>('SELECT content FROM conversation_feedbacks')
    expect(feedbacks.rows).toHaveLength(1)
    expect(feedbacks.rows[0]?.content).not.toContain('preço')
    const events = await core.listEvents({ personId: people.analyst, roles: ['employee'] }, people.analyst)
    expect(events.map((event) => [event.type, event.tier, event.summary]).sort()).toEqual([
      ['one_on_one_held', 'development', '1:1 com Marcos'],
    ])
  })

  it('reads a results meeting, a chat and a transcript the agent reads and drops', async () => {
    const results = await hook('POST', '', {
      source: 'recorder',
      externalId: 'meeting-2',
      kind: 'results_meeting',
      startedAt: '2027-03-03T13:00:00Z',
      minutes: 45,
      participants: ['marcos@example.com', 'bruna@example.com', 'caio@example.com'],
      findings: {
        criteria: [
          { key: 'result', met: true },
          { key: 'agreement', met: true },
          { key: 'attention', met: false },
        ],
      },
    })
    expect(results.body).toMatchObject({ status: 'stored', kind: 'results_meeting' })
    const chat = await hook('POST', '', {
      source: 'slack',
      externalId: 'dm-1',
      channel: 'chat',
      startedAt: '2027-03-04T13:00:00Z',
      participants: ['marcos@example.com', 'caio@example.com'],
    })
    expect(chat.body).toMatchObject({ status: 'stored', kind: 'other' })
    gateway.answer('conversations_read_meeting', {
      resultsMeeting: false,
      criteria: [
        { key: 'result', met: false, at: null, note: null },
        { key: 'agreement', met: false, at: null, note: null },
        { key: 'attention', met: true, at: 60, note: 'Disse o que preocupa' },
        { key: 'agenda', met: false, at: null, note: null },
      ],
      feedbacks: [
        {
          from: 'marcos@example.com',
          to: 'caio@example.com',
          at: 120,
          quote: 'Você precisa ser mais proativo.',
          criteria: [
            { key: 'example', met: false },
            { key: 'next_step', met: false },
          ],
          suggestion: 'Cite a reunião de segunda em que ele esperou o cliente ligar.',
        },
      ],
      agreements: [],
    })
    gateway.answer('conversations_read_climate', {
      sentiment: 2,
      themes: ['Carga de trabalho', 'Caio sobrecarregado', '"sem tempo"'],
    })
    gateway.answer('conversations_suggest_feedback', {
      suggestion:
        'Caio, na ligação com o cliente de segunda você esperou ele retornar. Da próxima vez, ligue primeiro.',
    })
    const transcript =
      'Marcos: Vamos falar da ligação com o cliente de segunda.\nMarcos: Caio, você precisa ser mais proativo.\nCaio: Entendi.'
    const read = await hook('POST', '', {
      source: 'recorder',
      externalId: 'meeting-3',
      startedAt: '2027-03-05T13:00:00Z',
      minutes: 20,
      participants: ['marcos@example.com', 'caio@example.com'],
      link: 'https://recorder.example.org/meetings/3',
      transcript,
    })
    expect(read.body).toMatchObject({ status: 'stored', kind: 'one_on_one' })
    const suggestCall = gateway.calls
      .filter((call) => call.feature === 'conversations_suggest_feedback')
      .at(-1)
    expect(suggestCall?.prompt).toContain(
      '<conversation>\nMarcos: Vamos falar da ligação com o cliente de segunda.',
    )
    expect(suggestCall?.prompt).toContain('<quote>Você precisa ser mais proativo.</quote>')
    expect(suggestCall?.prompt).toContain('- next_step: Próximo passo')
    const again = await hook('POST', '', {
      source: 'recorder',
      externalId: 'meeting-3',
      startedAt: '2027-03-05T13:00:00Z',
      minutes: 20,
      participants: ['marcos@example.com', 'caio@example.com'],
      transcript,
    })
    expect(again.body).toMatchObject({ status: 'duplicate' })
    expect(
      gateway.calls.filter((call) => call.feature === 'conversations_read_meeting').at(-1)?.prompt,
    ).toContain('<meeting_part>one_on_one</meeting_part>')
    const climateCall = gateway.calls.filter((call) => call.feature === 'conversations_read_climate').at(-1)
    expect(climateCall?.prompt).toContain('P1: P2, você precisa ser mais proativo.')
    expect(climateCall?.prompt).not.toMatch(/Marcos|Caio|example\.com/)
    const climate = await pool.query<{ held_on: string; kind: string; sentiment: number; themes: string[] }>(
      "SELECT to_char(held_on, 'YYYY-MM-DD') AS held_on, kind, sentiment, themes FROM conversation_climate",
    )
    expect(climate.rows).toEqual([
      { held_on: '2027-03-05', kind: 'one_on_one', sentiment: 2, themes: ['carga de trabalho'] },
    ])
    const logged = await pool.query<{ input: unknown; output: unknown }>(
      "SELECT input, output FROM agent_actions WHERE action = 'read_meeting'",
    )
    expect(JSON.stringify(logged.rows)).not.toContain('proativo')
    expect(logged.rows[0]?.input).toMatchObject({ length: transcript.length, participants: 2 })
    expect(gateway.calls.some((call) => call.feature.includes('conduct'))).toBe(false)
    const ignored = await hook('POST', '', {
      source: 'recorder',
      externalId: 'meeting-4',
      startedAt: '2027-03-05T15:00:00Z',
      participants: ['marcos@example.com', 'someone@outside.org'],
    })
    expect(ignored).toMatchObject({ status: 202, body: { status: 'ignored' } })
    const both = await hook('POST', '', {
      source: 'recorder',
      externalId: 'meeting-5',
      startedAt: '2027-03-05T15:00:00Z',
      participants: ['marcos@example.com', 'caio@example.com'],
      transcript: 'x',
      findings: {},
    })
    expect(both.status).toBe(400)
  })

  it('shows the people team the aggregates of each leader and never the content', async () => {
    clock = new Date('2027-03-06T12:00:00Z')
    const overview = await call(people.peopleTeam, 'GET', '/api/conversations/leaders?period=15d')
    expect(overview.status).toBe(200)
    expect(overview.body.rubric).toEqual({ version: 1 })
    expect(overview.body.period).toMatchObject({ key: '15d', days: 15, to: '2027-03-06' })
    const marcos = overview.body.leaders.find(
      (row: { leader: { id: string } }) => row.leader.id === people.manager,
    )
    expect(marcos).toMatchObject({
      people: 2,
      talkedWith: 2,
      score: 5.5,
      meetings: { oneOnOnes: 2, resultsMeetings: 1 },
      feedbacks: { given: 2, withExample: 1 },
      agenda: { oneOnOnes: 2, withAgenda: 1 },
    })
    expect(
      marcos.contacts.map((contact: { person: { name: string }; channel: string }) => contact.channel),
    ).toEqual(['meeting', 'meeting'])
    const quiet = Array.from({ length: 11 }, () => 0)
    expect(marcos.contacts.map((contact: { weeks: number[] }) => contact.weeks)).toEqual([
      [...quiet, 2],
      [...quiet, 3],
    ])
    expect(marcos.feedbacks.criteria).toContainEqual({
      key: 'example',
      name: 'Exemplo concreto',
      met: 1,
      total: 2,
    })
    expect(marcos.feedbacks.criteria.map((criterion: { key: string }) => criterion.key)).toEqual([
      'example',
      'next_step',
      'timely',
      'behavior',
    ])
    expect(marcos.criteria).toContainEqual({
      part: 'one_on_one',
      key: 'agreement',
      name: 'Saiu com combinado e prazo',
      met: 0,
      total: 2,
    })
    expect(marcos.alerts).toContainEqual({
      kind: 'weak_criterion',
      part: 'one_on_one',
      key: 'agreement',
      name: 'Saiu com combinado e prazo',
    })
    expect(JSON.stringify(overview.body)).not.toContain('proativo')
    expect(overview.body.totals).toMatchObject({ talkedWithEveryone: 1, averageScore: 5.5 })
    const audit = await new ReadAudit(pool).listForSubject({ kind: 'person', id: people.manager })
    expect(audit).toContainEqual(
      expect.objectContaining({
        viewerId: null,
        agent: 'conversations',
        field: 'conversation_signals',
        tier: 'development',
        purpose: 'leaders_overview',
        allowed: true,
      }),
    )
    const page = await call(people.peopleTeam, 'GET', `/api/conversations/leaders/${people.manager}`)
    expect(page.body).toMatchObject({ summary: { people: 2 }, content: null })
    const above = await call(people.director, 'GET', `/api/conversations/leaders/${people.manager}`)
    expect(above.body).toMatchObject({ summary: { people: 2 }, content: null })
    expect((await call(people.peer, 'GET', `/api/conversations/leaders/${people.manager}`)).status).toBe(403)
    expect((await call(people.admin, 'GET', `/api/conversations/leaders/${people.manager}`)).status).toBe(403)
    const own = await call(people.analyst, 'GET', '/api/conversations/leaders')
    expect(own.body.leaders).toEqual([])
    const leadersOf = async (viewer: string, query: string) =>
      (await call(viewer, 'GET', `/api/conversations/leaders${query}`)).body.leaders.map(
        (row: { leader: { id: string } }) => row.leader.id,
      )
    expect(await leadersOf(people.peopleTeam, '')).toContain(people.manager)
    expect(await leadersOf(people.peopleTeam, '?scope=team')).toEqual([])
    expect(await leadersOf(people.director, '?scope=team')).toEqual([people.manager])
    expect((await call(people.director, 'GET', '/api/conversations/leaders?scope=other')).status).toBe(400)
    const audits = await Promise.all(
      [people.manager, people.analyst, people.peer].map((id) =>
        new ReadAudit(pool).listForSubject({ kind: 'person', id }),
      ),
    )
    const contentReads = audits
      .flat()
      .filter((row) => ['conversation_signals', 'conversation_feedback'].includes(row.field))
    expect(contentReads.filter((row) => row.viewerId === people.peopleTeam)).toEqual([])
    expect(contentReads.filter((row) => row.viewerId === people.director)).toEqual([])
  })

  it('shows the leader their own meetings and feedbacks', async () => {
    const page = await call(people.manager, 'GET', `/api/conversations/leaders/${people.manager}`)
    expect(page.body.content.meetings).toHaveLength(3)
    expect(page.body.content.meetings[0]).toMatchObject({
      kind: 'one_on_one',
      person: { name: 'Caio' },
      score: 2,
    })
    expect(page.body.content.feedbacks).toContainEqual(
      expect.objectContaining({
        receiver: expect.objectContaining({ name: 'Caio' }),
        quote: 'Você precisa ser mais proativo.',
        suggestion:
          'Caio, na ligação com o cliente de segunda você esperou ele retornar. Da próxima vez, ligue primeiro.',
        criteria: expect.arrayContaining([
          expect.objectContaining({
            key: 'next_step',
            name: 'Próximo passo',
            detail: 'Diz o que fazer igual ou diferente da próxima vez',
          }),
        ]),
      }),
    )
  })

  it('lists the 1:1s of the leader calendar with the recorded ones that were not on it', async () => {
    const path = `/api/conversations/leaders/${people.manager}`
    const caioOf = (body: { summary: { contacts: { person: { name: string } }[] } }) =>
      body.summary.contacts.find((contact) => contact.person.name === 'Caio') as unknown as {
        lastAt: string
        channel: string
        kind: string
        daysWithout: number
        weeks: number[]
      }
    const sum = (weeks: number[]) => weeks.reduce((total, count) => total + count, 0)
    clock = new Date('2027-03-07T12:00:00Z')
    const before = caioOf((await call(people.manager, 'GET', path)).body)
    calendarItems = [
      { email: 'bruna@example.com', startsAt: '2027-03-05T10:00:00.000Z', status: 'cancelled' },
      { email: 'caio@example.com', startsAt: '2027-03-07T10:00:00.000Z', status: 'held' },
      { email: 'bruna@example.com', startsAt: '2027-03-12T10:00:00.000Z', status: 'scheduled' },
      { email: 'someone@example.com', startsAt: '2027-03-13T10:00:00.000Z', status: 'scheduled' },
    ]
    clock = new Date('2027-03-07T12:30:00Z')
    await conversations.service.warmCalendars()
    const page = await call(people.manager, 'GET', path)
    expect(
      page.body.calendar.map(
        (item: { person: { name: string }; startsAt: string; status: string; onCalendar: boolean }) => [
          item.person.name,
          item.startsAt,
          item.status,
          item.onCalendar,
        ],
      ),
    ).toEqual([
      ['Bruna', '2027-03-02T14:00:00.000Z', 'held', false],
      ['Bruna', '2027-03-05T10:00:00.000Z', 'cancelled', true],
      ['Caio', '2027-03-05T13:00:00.000Z', 'held', false],
      ['Caio', '2027-03-07T10:00:00.000Z', 'held', true],
      ['Bruna', '2027-03-12T10:00:00.000Z', 'scheduled', true],
    ])
    const caio = caioOf(page.body)
    expect(caio).toMatchObject({
      lastAt: '2027-03-07T10:00:00.000Z',
      channel: 'meeting',
      kind: 'one_on_one',
      daysWithout: 0,
    })
    expect(sum(caio.weeks)).toBe(sum(before.weeks) + 1)
    calendarItems = []
    clock = new Date('2027-03-07T13:00:00Z')
    await conversations.service.warmCalendars()
  })

  it('lets only the two people read a one-on-one', async () => {
    const mine = await call(people.analyst, 'GET', '/api/conversations/mine?period=month')
    expect(
      mine.body.conversations.map((item: { kind: string; role: string }) => [item.kind, item.role]),
    ).toEqual([
      ['results_meeting', 'participant'],
      ['one_on_one', 'led'],
    ])
    const id = mine.body.conversations[1].id
    const detail = await call(people.analyst, 'GET', `/api/conversations/${id}`)
    expect(detail.body).toMatchObject({
      kind: 'one_on_one',
      minutes: 32,
      link: 'https://recorder.example.org/meetings/1',
      leader: { name: 'Marcos' },
      person: { name: 'Bruna' },
      score: 6.5,
      agreements: ['Bruna manda a proposta até sexta'],
    })
    expect(detail.body.participants).toHaveLength(2)
    expect(detail.body.criteria[0]).toEqual({
      key: 'result',
      name: 'Falou de resultado',
      detail: 'Número da pessoa ou do time aparece na conversa',
      met: true,
      at: 252,
      note: 'Falou da meta do mês',
    })
    expect(detail.body.feedbacks[0].criteria).toEqual([])
    const given = await call(people.manager, 'GET', `/api/conversations/${id}`)
    expect(given.status).toBe(200)
    expect(given.body.feedbacks[0].criteria).toEqual([
      {
        key: 'example',
        name: 'Exemplo concreto',
        detail: 'Fala de uma situação real, não de um traço da pessoa',
        met: true,
      },
      {
        key: 'next_step',
        name: 'Próximo passo',
        detail: 'Diz o que fazer igual ou diferente da próxima vez',
        met: true,
      },
    ])
    const { rows: states } = await pool.query(
      `SELECT id, state FROM conversation_feedbacks WHERE conversation_id = $1`,
      [id],
    )
    await pool.query(`UPDATE conversation_feedbacks SET state = 'earlier' WHERE conversation_id = $1`, [id])
    const heard = await call(people.analyst, 'GET', `/api/conversations/${id}`)
    expect(heard.body.feedbacks[0]).toMatchObject({
      quote: given.body.feedbacks[0].quote,
      criteria: [],
      suggestion: null,
    })
    const spoken = await call(people.manager, 'GET', `/api/conversations/${id}`)
    expect(spoken.body.feedbacks[0].criteria).toHaveLength(2)
    for (const row of states)
      await pool.query(`UPDATE conversation_feedbacks SET state = $2 WHERE id = $1`, [row.id, row.state])
    for (const outsider of [people.peopleTeam, people.director, people.peer]) {
      expect((await call(outsider, 'GET', `/api/conversations/${id}`)).status).toBe(403)
    }
    const audit = await new ReadAudit(pool).listForSubject({ kind: 'person', id: people.manager })
    expect(audit).toContainEqual(
      expect.objectContaining({ viewerId: people.peopleTeam, purpose: 'conversation_page', allowed: false }),
    )
  })

  it('exposes no alert on any route and keeps no alert table', async () => {
    for (const person of [people.manager, people.peopleTeam, people.admin]) {
      const headers = { cookie: cookies.get(person) ?? '' }
      expect((await app.request('/api/conversations/alerts', { headers })).status).toBe(400)
      const seen = await app.request('/api/conversations/alerts/00000000-0000-4000-8000-000000000001/seen', {
        method: 'POST',
        headers,
      })
      expect(seen.status).toBe(404)
    }
    const table = await pool.query("SELECT to_regclass('conversation_alerts') AS name")
    expect(table.rows[0].name).toBeNull()
  })

  it('warns when someone goes longer than the minimum without a conversation', async () => {
    clock = new Date('2027-04-10T12:00:00Z')
    await signIn(people.manager, people.peopleTeam)
    const overview = await call(people.peopleTeam, 'GET', '/api/conversations/leaders')
    const marcos = overview.body.leaders.find(
      (row: { leader: { id: string } }) => row.leader.id === people.manager,
    )
    expect(marcos.talkedWith).toBe(0)
    expect(marcos.alerts).toContainEqual({ kind: 'no_conversation', people: 2, days: 37 })
    expect(marcos.contacts.every((contact: { late: boolean }) => contact.late)).toBe(true)
  })

  it('drafts a rubric from the people team material and keeps weights at 100', async () => {
    gateway.answer('conversations_draft_rubric', {
      parts: {
        one_on_one: {
          title: 'Um bom 1:1',
          criteria: [
            {
              key: 'career',
              name: 'Falou de carreira',
              detail: 'A pessoa fala do próximo passo dela',
              weight: 2,
            },
            {
              key: 'agenda',
              name: 'Liderado trouxe pauta',
              detail: 'A pessoa chega com assuntos',
              weight: 1,
            },
          ],
        },
        results_meeting: {
          title: 'Uma boa R1',
          criteria: [{ key: 'Result!', name: 'Olhou o número', detail: 'A meta aparece', weight: 10 }],
        },
        feedback: {
          title: 'Um bom feedback',
          criteria: [{ key: 'example', name: 'Exemplo concreto', detail: 'Uma situação real', weight: 50 }],
        },
      },
    })
    expect(
      (await call(people.manager, 'POST', '/api/conversations/rubric/draft/ai', { material: 'x'.repeat(30) }))
        .status,
    ).toBe(403)
    const drafted = await call(people.peopleTeam, 'POST', '/api/conversations/rubric/draft/ai', {
      material: 'Um bom 1:1 fala de carreira e a pessoa traz a pauta dela.',
    })
    expect(drafted.body).toMatchObject({ version: 2, source: 'agent', publishedAt: null })
    expect(
      drafted.body.definition.parts.one_on_one.criteria.map((item: { weight: number }) => item.weight),
    ).toEqual([67, 33])
    expect(drafted.body.definition.parts.results_meeting.criteria[0]).toMatchObject({
      key: 'result',
      weight: 100,
    })
    const edited = structuredClone(drafted.body.definition)
    edited.minimum.noConversationDays = 21
    const saved = await call(people.peopleTeam, 'PUT', '/api/conversations/rubric/draft', {
      definition: edited,
    })
    expect(saved.body).toMatchObject({ version: 2, source: 'person' })
    expect(
      (await call(people.peopleTeam, 'PUT', '/api/conversations/rubric/draft', { definition: { parts: {} } }))
        .status,
    ).toBe(400)
  })
  it('captures the feedback a leader gives in a Slack direct message, and only the leader one', async () => {
    gateway.answer('conversations_read_chat_feedback', {
      feedbacks: [
        {
          from: 'marcos@example.com',
          to: 'caio@example.com',
          at: null,
          quote: 'Sua revisão do contrato evitou um erro grande, obrigado.',
          criteria: [{ key: 'example', met: true }],
          suggestion: null,
        },
        {
          from: 'caio@example.com',
          to: 'marcos@example.com',
          at: null,
          quote: 'Valeu pelo apoio.',
          criteria: [],
          suggestion: null,
        },
      ],
    })
    const stored = await hook('POST', '', {
      source: 'slack_dm',
      externalId: 'D9:2027-03-08',
      channel: 'chat',
      startedAt: '2027-03-08T18:00:00Z',
      participants: ['marcos@example.com', 'caio@example.com'],
      transcript:
        '14:58 marcos@example.com: Sua revisão do contrato evitou um erro grande, obrigado.\n15:00 caio@example.com: Valeu pelo apoio.',
    })
    expect(stored.body).toMatchObject({ status: 'stored', kind: 'other' })
    const call = gateway.calls.filter((item) => item.feature === 'conversations_read_chat_feedback').at(-1)
    expect(call?.prompt).toContain('<leader>marcos@example.com</leader>')
    const evidence = await conversations.service.reviewEvidenceOf(
      { agent: 'test', purpose: 'test' },
      people.peer,
      '2027-03-08',
      '2027-03-08',
    )
    expect(evidence.feedbacks).toEqual([
      expect.objectContaining({
        quote: 'Sua revisão do contrato evitou um erro grande, obrigado.',
        fromLeader: true,
        channel: 'chat',
      }),
    ])
    const manager = await conversations.service.reviewEvidenceOf(
      { agent: 'test', purpose: 'test' },
      people.manager,
      '2027-03-08',
      '2027-03-08',
    )
    expect(manager.feedbacks).toEqual([])
  })

  it('keeps only what was said to the person, not what people planned, retold or gave as an example', async () => {
    const said = (quote: string, to = 'bruna@example.com') => ({
      from: 'marcos@example.com',
      to,
      at: 60,
      quote,
      criteria: [{ key: 'example', met: false }],
      suggestion: null,
    })
    gateway.answer('conversations_read_meeting', {
      resultsMeeting: false,
      criteria: [],
      feedbacks: [
        said('Bruna, na reunião de ontem você trouxe o risco cedo.'),
        said('Quero dizer para a Bruna que ela precisa avisar antes.'),
        said('Por exemplo, eu falaria: você demorou para responder.', 'caio@example.com'),
      ],
      agreements: [],
    })
    gateway.answer('conversations_check_feedback', (item: { prompt: string }) => {
      const quote = /<quote[^>]*>(.*)<\/quote>/.exec(item.prompt)?.[1] ?? ''
      if (quote.startsWith('Quero dizer')) return { act: 'planned' }
      return { act: quote.startsWith('Por exemplo') ? 'example' : 'given' }
    })
    const before = gateway.calls.length
    const stored = await hook('POST', '', {
      source: 'recorder',
      externalId: 'meeting-acts',
      startedAt: '2027-03-09T13:00:00Z',
      participants: ['marcos@example.com', 'bruna@example.com', 'caio@example.com'],
      lines: [
        {
          speaker: 'Marcos',
          email: 'marcos@example.com',
          at: 30,
          text: 'Quero dizer para a Bruna que ela precisa avisar antes.',
        },
        { speaker: 'Bruna', email: 'bruna@example.com', at: 50, text: 'Oi, cheguei.' },
        {
          speaker: 'Marcos',
          email: 'marcos@example.com',
          at: 60,
          text: 'Bruna, na reunião de ontem você trouxe o risco cedo.',
        },
      ],
    })
    expect(stored.body.status).toBe('stored')
    const calls = gateway.calls.slice(before)
    const checks = calls.filter((item) => item.feature === 'conversations_check_feedback')
    expect(checks).toHaveLength(3)
    expect(checks[0]?.prompt).toContain('<presence>the receiver speaks 1 times, first at 00:50')
    expect(checks[2]?.prompt).toContain('<presence>the receiver never speaks in this conversation</presence>')
    expect(calls.filter((item) => item.feature === 'conversations_suggest_feedback')).toHaveLength(1)
    const rows = await pool.query(
      'SELECT receiver_id FROM conversation_feedbacks WHERE conversation_id = $1',
      [stored.body.id],
    )
    expect(rows.rows).toEqual([{ receiver_id: people.analyst }])
    const events = await pool.query(
      "SELECT person_id FROM timeline_events WHERE type = 'feedback_given' AND ref = $1",
      [`conversation:${stored.body.id}`],
    )
    expect(events.rows).toEqual([])
  })

  it('keeps a direct message as contact, without the feedback, when the check fails', async () => {
    gateway.answer('conversations_read_chat_feedback', {
      feedbacks: [
        {
          from: 'marcos@example.com',
          to: 'caio@example.com',
          at: null,
          quote: 'Boa revisão.',
          criteria: [],
          suggestion: null,
        },
      ],
    })
    gateway.answer('conversations_check_feedback', () => {
      throw new Error('offline')
    })
    const stored = await hook('POST', '', {
      source: 'slack_dm',
      externalId: 'D9:2027-03-10',
      channel: 'chat',
      startedAt: '2027-03-10T18:00:00Z',
      participants: ['marcos@example.com', 'caio@example.com'],
      transcript: '14:58 marcos@example.com: Boa revisão.',
    })
    expect(stored.body).toMatchObject({ status: 'stored', kind: 'other' })
    const rows = await pool.query('SELECT 1 FROM conversation_feedbacks WHERE conversation_id = $1', [
      stored.body.id,
    ])
    expect(rows.rowCount).toBe(0)
  })
})
