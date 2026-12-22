import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway, type FakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import { ComplianceStore } from '../compliance/store.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { fixedLaunches } from '../launches/store.js'
import { createTestVault } from '../security/testing.js'
import { createFakeSlackDirect, type FakeSlackDirect } from '../slack/testing.js'
import { type ConversationsModule, createConversationsModule, loadKeepAudio } from './index.js'
import { MAX_LINE_TEXT } from './lines.js'
import { starterRubric } from './rubric.js'

const token = 'recorder-token-'.padEnd(40, 'x')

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

const byPair = (left: { personId: string }, right: { personId: string }) =>
  left.personId.localeCompare(right.personId)

const reading = () => ({
  resultsMeeting: false,
  criteria: [{ key: 'result', met: true, at: 10, note: null }],
  feedbacks: [],
  agreements: ['Bruna manda a proposta'],
})

async function seedPeople(core: CoreStore) {
  await core.upsertPerson(person(people.ceo, 'Ana', null))
  await core.upsertPerson(person(people.director, 'Diana', people.ceo))
  await core.upsertPerson(person(people.manager, 'Marcos', people.director))
  await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
  await core.upsertPerson(person(people.peer, 'Caio', people.manager))
  await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
}

const hooksOf = (conversations: ConversationsModule) => {
  const app = new Hono()
  app.route('/hooks/conversations', conversations.hookRoutes as Hono)
  return async (body: string | object, headers: Record<string, string> = {}) => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body)
    const response = await app.request('/hooks/conversations', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers },
      body: raw,
    })
    const text = await response.text()
    let parsed: unknown = text
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = text
    }
    return { status: response.status, body: parsed as Record<string, unknown> }
  }
}

describe('keep audio switch', () => {
  it('is on only when the variable says on', () => {
    expect(loadKeepAudio({})).toBe(false)
    expect(loadKeepAudio({ COMPLIANCE_KEEP_AUDIO: 'off' })).toBe(false)
    expect(loadKeepAudio({ COMPLIANCE_KEEP_AUDIO: ' ON ' })).toBe(true)
  })
})

describe.skipIf(!testDatabaseUrl)('meeting ingest', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let vault: Awaited<ReturnType<typeof createTestVault>>
  let gateway: FakeGateway
  let slack: FakeSlackDirect
  let sessions: SessionStore
  let conversations: ConversationsModule
  let withAudio: ConversationsModule
  let post: ReturnType<typeof hooksOf>
  let postWithAudio: ReturnType<typeof hooksOf>
  let clock = new Date('2027-03-01T12:00:00Z')
  const peopleTeam = { personId: people.peopleTeam, roles: ['people_team'] as const }

  const readCalls = () => gateway.calls.filter((call) => call.feature === 'conversations_read_meeting')
  const count = async (table: string) =>
    Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows[0]?.n)

  const publish = async () => {
    await conversations.service.saveDraft(peopleTeam, starterRubric)
    return conversations.service.publish(peopleTeam)
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool, () => clock.getTime())
    await seedPeople(core)
    await sessions.grantRole(people.peopleTeam, 'listening_recipient')
    gateway = createFakeGateway({
      conversations_read_meeting: reading(),
      conversations_check_feedback: { act: 'given' },
      conversations_read_climate: { sentiment: 3, themes: ['carga de trabalho'] },
    })
    slack = createFakeSlackDirect()
    const base = {
      launches: fixedLaunches({ feedback_confirmation: { enabled: false } }),
      pool,
      core,
      vault,
      gateway,
      inboundToken: token,
      slack: { direct: slack },
      roles: sessions,
      baseUrl: 'https://people.example.com',
      cases: new ComplianceStore(pool),
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    }
    conversations = createConversationsModule(base)
    withAudio = createConversationsModule({ ...base, keepAudio: true })
    post = hooksOf(conversations)
    postWithAudio = hooksOf(withAudio)
    await conversations.seedStarter()
  })

  afterAll(async () => {
    await close()
  })

  const meeting = (externalId: string, extra: Record<string, unknown> = {}) => ({
    source: 'recorder',
    externalId,
    startedAt: '2027-03-05T14:00:00Z',
    minutes: 30,
    participants: ['marcos@example.com', 'bruna@example.com'],
    ...extra,
  })

  it('accepts a body of 1 MB with a long transcript and refuses a bigger one', async () => {
    const transcript = 'Marcos: falou sobre a meta. '.repeat(32_000)
    expect(transcript.length).toBeGreaterThan(200_000)
    const body = JSON.stringify(meeting('big-1', { transcript }))
    expect(body.length).toBeLessThan(1024 * 1024)
    const accepted = await post(body, { 'content-length': String(body.length) })
    expect(accepted).toMatchObject({ status: 200, body: { status: 'stored' } })
    const huge = JSON.stringify(meeting('big-2', { transcript: 'x'.repeat(1024 * 1024) }))
    const refused = await post(huge, { 'content-length': String(huge.length) })
    expect(refused.status).toBe(413)
    expect(await count('conversations')).toBe(1)
  })

  it('reads lines with the e-mail of the speaker matched to the person', async () => {
    const before = readCalls().length
    const stored = await post(
      meeting('lines-1', {
        startedAt: '2027-03-05T15:00:00Z',
        lines: [
          { speaker: 'M. Silva', email: 'MARCOS@example.com', at: 5, text: 'Como foi a semana?' },
          {
            speaker: 'Bruna S',
            email: 'bruna@example.com',
            at: '2027-03-05T15:01:05Z',
            text: 'Bem.\nFechei a proposta.',
          },
          { speaker: 'Visitante', email: 'guest@outside.org', at: '2027-03-05T14:59:00Z', text: 'Oi' },
          { speaker: 'Sem email', at: 3725, text: 'Tchau' },
        ],
        transcript: 'ignored transcript text',
      }),
    )
    expect(stored).toMatchObject({ status: 200, body: { status: 'stored', kind: 'one_on_one' } })
    const prompt = readCalls().at(-1)?.prompt ?? ''
    expect(readCalls()).toHaveLength(before + 1)
    expect(prompt).toContain('[00:05] Marcos <marcos@example.com>: Como foi a semana?')
    expect(prompt).toContain('[01:05] Bruna <bruna@example.com>: Bem. Fechei a proposta.')
    expect(prompt).toContain('[00:00] Visitante <guest@outside.org>: Oi')
    expect(prompt).toContain('[62:05] Sem email: Tchau')
    expect(prompt).not.toContain('ignored transcript text')
    expect(prompt).not.toContain('M. Silva')
    const logged = await pool.query('SELECT input, output FROM agent_actions')
    expect(JSON.stringify(logged.rows)).not.toContain('proposta')
  })

  it('refuses lines together with findings and a line that is too long', async () => {
    const both = await post(
      meeting('lines-2', {
        lines: [{ speaker: 'Marcos', at: 1, text: 'oi' }],
        findings: {},
      }),
    )
    expect(both.status).toBe(400)
    const tooLong = await post(
      meeting('lines-3', { lines: [{ speaker: 'Marcos', at: 1, text: 'x'.repeat(MAX_LINE_TEXT + 1) }] }),
    )
    expect(tooLong.status).toBe(400)
    expect(tooLong.body).toEqual({
      error: 'invalid_input',
      issues: [{ path: 'lines.0.text', code: 'too_big' }],
    })
  })

  it('opens no case from a meeting, whatever is said in it, and still reads the meeting and its climate', async () => {
    const before = gateway.calls.length
    const climateBefore = await count('conversation_climate')
    const response = await postWithAudio(meeting('no-case', { transcript: 'Marcos: vou acabar com você' }))
    expect(response.body).toMatchObject({ status: 'stored' })
    expect(response.body).not.toHaveProperty('keepAudio')
    expect(new Set(gateway.calls.slice(before).map((call) => call.feature))).toEqual(
      new Set(['conversations_read_meeting', 'conversations_read_climate']),
    )
    expect(await count('conversation_climate')).toBe(climateBefore + 1)
    expect(await count('compliance_cases')).toBe(0)
  })

  it('says keepAudio only when the switch is on and the meeting has a case', async () => {
    await new ComplianceStore(pool).record({
      id: randomUUID(),
      dedupeKey: vault.index('compliance_case', 'recorder:audio-on'),
      openedOn: '2027-03-05',
      objectKey: 'cases/1/evidence.json',
    })
    const off = await post(meeting('audio-on', { transcript: 'Marcos: oi' }))
    expect(off.body).toMatchObject({ status: 'stored' })
    expect(off.body).not.toHaveProperty('keepAudio')
    const on = await postWithAudio(meeting('audio-on', { transcript: 'Marcos: oi' }))
    expect(on.body).toMatchObject({ status: 'duplicate', keepAudio: true })
    const withoutCase = await postWithAudio(meeting('audio-clean', { transcript: 'Marcos: oi' }))
    expect(withoutCase.body).toMatchObject({ status: 'stored' })
    expect(withoutCase.body).not.toHaveProperty('keepAudio')
    const findingsOnly = await postWithAudio(meeting('audio-findings', { findings: {} }))
    expect(findingsOnly.body).not.toHaveProperty('keepAudio')
  })

  it('answers duplicate for a meeting sent again, without the model and without writes', async () => {
    const first = await post(meeting('dup-1', { transcript: 'Marcos: oi' }))
    expect(first.body.status).toBe('stored')
    const calls = gateway.calls.length
    const stamp = await pool.query('SELECT received_at FROM conversations WHERE external_id = $1', ['dup-1'])
    const again = await post(meeting('dup-1', { transcript: 'Marcos: oi' }))
    expect(again).toMatchObject({ status: 200, body: { status: 'duplicate', id: first.body.id } })
    expect(again.body).not.toHaveProperty('keepAudio')
    expect(gateway.calls).toHaveLength(calls)
    const after = await pool.query('SELECT received_at FROM conversations WHERE external_id = $1', ['dup-1'])
    expect(after.rows).toEqual(stamp.rows)
  })

  it('scores again a meeting stored with no rubric once one applies, and tells nobody', async () => {
    const meetingId = 'rescore-1'
    const first = await post(meeting(meetingId, { transcript: 'Marcos: oi' }))
    expect(first.body).toMatchObject({ status: 'stored', kind: 'one_on_one' })
    const stored = await pool.query<{ rubric_version: number | null; signals: string | null }>(
      'SELECT rubric_version, signals FROM conversations WHERE external_id = $1',
      [meetingId],
    )
    expect(stored.rows[0]).toEqual({ rubric_version: null, signals: null })
    const run = () => (conversations.notices as NonNullable<ConversationsModule['notices']>).runOnce()
    await run()
    const sentBefore = slack.sent.length
    expect((await post(meeting(meetingId, { transcript: 'Marcos: oi' }))).body.status).toBe('duplicate')

    await publish()
    clock = new Date('2027-03-02T12:00:00Z')
    const calls = readCalls().length
    const again = await post(meeting(meetingId, { transcript: 'Marcos: oi' }))
    expect(again).toMatchObject({ status: 200, body: { status: 'stored', id: first.body.id } })
    expect(readCalls()).toHaveLength(calls + 1)
    const rescored = await pool.query<{ rubric_version: number | null; signals: string | null }>(
      'SELECT rubric_version, signals FROM conversations WHERE external_id = $1',
      [meetingId],
    )
    expect(rescored.rows[0]?.rubric_version).toBe(1)
    expect(rescored.rows[0]?.signals).not.toBeNull()
    const climate = await pool.query('SELECT 1 FROM conversation_climate WHERE conversation_id = $1', [
      first.body.id,
    ])
    expect(climate.rowCount).toBe(1)
    await post(meeting(meetingId, { transcript: 'Marcos: oi' }))
    await run()
    expect(slack.sent).toHaveLength(sentBefore)
  })

  it('keeps feedbacks one per conversation, with no line in the timeline, when a meeting is scored again', async () => {
    gateway.answer('conversations_read_meeting', {
      ...reading(),
      feedbacks: [
        {
          from: 'marcos@example.com',
          to: 'bruna@example.com',
          at: 50,
          quote: 'Você contornou o preço bem.',
          criteria: [{ key: 'example', met: true }],
          suggestion: null,
        },
      ],
    })
    const meetingId = 'rescore-2'
    clock = new Date('2027-03-10T12:00:00Z')
    const startedAt = '2027-03-11T14:00:00Z'
    const first = await post(meeting(meetingId, { startedAt, transcript: 'Marcos: oi' }))
    const feedbacks = () =>
      pool.query('SELECT id FROM conversation_feedbacks WHERE conversation_id = $1', [first.body.id])
    const events = () =>
      pool.query("SELECT id FROM timeline_events WHERE type = 'feedback_given' AND ref = $1", [
        `conversation:${first.body.id}`,
      ])
    expect((await feedbacks()).rowCount).toBe(1)
    expect((await events()).rowCount).toBe(0)
    await publish()
    clock = new Date('2027-03-12T12:00:00Z')
    const again = await post(meeting(meetingId, { startedAt, transcript: 'Marcos: oi' }))
    expect(again.body.status).toBe('stored')
    expect((await feedbacks()).rowCount).toBe(1)
    expect((await events()).rowCount).toBe(0)
  })
})

describe.skipIf(!testDatabaseUrl)('meetings sent again from the past', () => {
  let pool: Pool
  let close: () => Promise<void>
  let conversations: ConversationsModule
  let slack: FakeSlackDirect
  let clock = new Date('2027-06-01T12:00:00Z')

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    const sessions = new SessionStore(pool, () => clock.getTime())
    await seedPeople(core)
    slack = createFakeSlackDirect()
    conversations = createConversationsModule({
      pool,
      core,
      vault,
      gateway: createFakeGateway(),
      slack: { direct: slack },
      roles: sessions,
      baseUrl: 'https://people.example.com',
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
  })

  afterAll(async () => {
    await close()
  })

  const run = () => (conversations.notices as NonNullable<ConversationsModule['notices']>).runOnce()

  const send = (externalId: string, startedAt: string, other: string) =>
    conversations.service.ingest({
      source: 'recorder',
      externalId,
      startedAt,
      participants: ['marcos@example.com', other],
      findings: {},
    })

  it('does not tell anyone they are late because old meetings arrived', async () => {
    await send('old-1', '2027-03-15T14:00:00Z', 'bruna@example.com')
    await send('old-2', '2027-03-02T14:00:00Z', 'bruna@example.com')
    await send('old-3', '2027-04-02T14:00:00Z', 'diana@example.com')
    expect(await run()).toEqual({ late: 0, calendar: 0, unreachable: 0 })
    expect(slack.sent).toEqual([])
    expect(await conversations.service.lateContacts()).toEqual([])
  })

  it('counts from the day of the conversation, as the leaders page does, even when no notice is due', async () => {
    const { contacts } = await conversations.service.overdueContacts()
    const viewer = { personId: people.peopleTeam, roles: ['people_team' as const] }
    const page = await conversations.service.leaders(viewer, 'month')
    const onPage = page.leaders.flatMap((row) =>
      row.contacts
        .filter((contact) => contact.late)
        .map((contact) => ({
          leaderId: row.leader.id,
          personId: contact.person.id,
          days: contact.daysWithout,
        })),
    )
    expect(contacts.length).toBeGreaterThan(0)
    expect(
      contacts.map(({ leaderId, personId, days }) => ({ leaderId, personId, days })).sort(byPair),
    ).toEqual(onPage.sort(byPair))
  })

  it('starts counting from the day the history arrived', async () => {
    clock = new Date('2027-07-02T12:00:00Z')
    const result = await run()
    expect(result.late).toBeGreaterThan(0)
    expect(slack.sent.some((item) => item.email === 'marcos@example.com')).toBe(true)
  })

  it('counts a meeting that reached Colmeia on its day as held that day', async () => {
    clock = new Date('2027-07-03T12:00:00Z')
    await send('live-1', '2027-07-03T11:00:00Z', 'bruna@example.com')
    const late = await conversations.service.lateContacts()
    expect(late.find((item) => item.personId === people.analyst)).toBeUndefined()
    expect((await pool.query('SELECT 1 FROM conversations')).rowCount).toBe(4)
  })
})
