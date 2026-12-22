import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createFeedbackModule, type FeedbackModule } from '../feedback/index.js'
import { LaunchStore } from '../launches/store.js'
import { createTestVault } from '../security/testing.js'
import { createFakeSlackDirect, type FakeSlackDirect } from '../slack/testing.js'
import { noticeAudienceOf } from './feedbacks.js'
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

const viewer = (personId: string, roles: Viewer['roles'] = ['employee']): Viewer => ({ personId, roles })
const ana = viewer(people.ceo)
const marcos = viewer(people.manager)
const bruna = viewer(people.analyst)
const caio = viewer(people.peer)
const lia = viewer(people.peopleTeam, ['employee', 'people_team'])

const said = (from: string, to: string, quote: string) => ({
  from: `${from}@example.com`,
  to: `${to}@example.com`,
  at: 60,
  quote,
  criteria: [],
  suggestion: `Diga de um jeito mais claro: ${quote}`,
})

describe('who gets the feedback notice', () => {
  it('is nobody until someone is named', () => {
    expect(noticeAudienceOf(undefined)).toEqual(new Set())
    expect(noticeAudienceOf(' , ')).toEqual(new Set())
    expect(noticeAudienceOf('Ana@Example.com, caio@example.com')).toEqual(
      new Set(['ana@example.com', 'caio@example.com']),
    )
    expect(noticeAudienceOf('*')).toBe('everyone')
  })
})

describe.skipIf(!testDatabaseUrl)('feedback heard in a conversation', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let launches: LaunchStore
  let slack: FakeSlackDirect
  let conversations: ConversationsModule
  let feedback: FeedbackModule
  let clock = new Date('2027-03-01T15:00:00Z')
  const noticesTo = new Set<string>()

  const hear = (externalId: string, participants: string[], feedbacks: ReturnType<typeof said>[]) =>
    conversations.service.ingest({
      source: 'recorder',
      externalId,
      startedAt: clock.toISOString(),
      participants: participants.map((name) => `${name}@example.com`),
      findings: { feedbacks },
    })
  const mine = (who: Viewer) => feedback.service.mine(who)
  const timeline = async (personId: string) =>
    Number(
      (
        await pool.query<{ n: string }>(
          `SELECT count(*) AS n FROM timeline_events WHERE person_id = $1 AND type = 'feedback_given'`,
          [personId],
        )
      ).rows[0]?.n,
    )
  const evidence = (personId: string) =>
    conversations.service.reviewEvidenceOf(
      { agent: 'performance', purpose: 'test' },
      personId,
      '2027-01-01',
      '2027-12-31',
    )

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.manager, 'Marcos', people.ceo))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peer, 'Caio', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    launches = new LaunchStore(pool)
    slack = createFakeSlackDirect()
    const base = {
      pool,
      core,
      vault,
      gateway: createFakeGateway(),
      launches,
      baseUrl: 'https://people.example.com',
      now: () => clock,
    }
    conversations = createConversationsModule({
      ...base,
      slack: { direct: slack },
      feedbackNoticesTo: noticesTo,
      timeZone: 'America/Sao_Paulo',
    })
    feedback = createFeedbackModule({ ...base, heard: conversations.heard, slack: null })
  })

  afterAll(async () => {
    await close()
  })

  it('is seen only by who gave it until that person confirms', async () => {
    const stored = await hear(
      'review',
      ['caio', 'bruna', 'marcos'],
      [said('caio', 'bruna', 'Você trouxe os riscos cedo e o time evitou retrabalho.')],
    )
    const id = stored.status === 'stored' ? stored.id : ''
    expect((await mine(caio)).waiting).toMatchObject([
      {
        source: 'heard',
        receiver: { name: 'Bruna' },
        leader: { name: 'Marcos' },
        where: 'meeting',
        text: 'Você trouxe os riscos cedo e o time evitou retrabalho.',
        suggestion: expect.stringContaining('mais claro'),
      },
    ])
    expect(await feedback.service.waitingCount(caio)).toBe(1)
    expect(await feedback.service.waitingCount(bruna)).toBe(0)
    for (const other of [bruna, marcos, ana, lia]) {
      const seen = await mine(other)
      expect([seen.waiting, seen.received, seen.given, seen.team]).toEqual([[], [], [], []])
    }
    expect((await conversations.service.conversation(bruna, id)).feedbacks).toEqual([])
    expect((await conversations.service.conversation(marcos, id)).feedbacks).toEqual([])
    expect((await conversations.service.conversation(caio, id)).feedbacks).toHaveLength(1)
    expect((await evidence(people.analyst)).feedbacks).toEqual([])
    expect((await conversations.service.activityOf(people.analyst, '2027-01-01')).feedbacksReceived).toBe(0)
    expect(await feedback.service.recentCount(people.analyst)).toBe(0)
    expect(await timeline(people.analyst)).toBe(0)
  })

  it('reaches the receiver and their direct leader after the ok, without the suggestion', async () => {
    const [item] = (await mine(caio)).waiting
    for (const other of [bruna, marcos, lia])
      await expect(
        feedback.service.decideHeard(other, item?.id ?? '', { choice: 'confirm' }),
      ).rejects.toMatchObject({ code: 'not_found' })
    const after = await feedback.service.decideHeard(caio, item?.id ?? '', {
      choice: 'confirm',
      text: 'Bruna, você trouxe os riscos na segunda, e o time evitou retrabalho.',
    })
    expect(after.waiting).toEqual([])
    expect(after.given).toMatchObject([{ text: expect.stringContaining('na segunda') }])
    const received = (await mine(bruna)).received
    expect(received).toMatchObject([
      { giver: { name: 'Caio' }, text: expect.stringContaining('na segunda'), suggestion: null },
    ])
    expect(received[0]?.conversationId).not.toBeNull()
    expect((await mine(marcos)).team).toMatchObject([
      { giver: { name: 'Caio' }, receiver: { name: 'Bruna' }, suggestion: null },
    ])
    for (const other of [ana, lia]) {
      const seen = await mine(other)
      expect([seen.received, seen.given, seen.team]).toEqual([[], [], []])
    }
    expect((await evidence(people.analyst)).feedbacks).toMatchObject([
      { quote: expect.stringContaining('na segunda'), suggestion: null },
    ])
    expect(await feedback.service.recentCount(people.analyst)).toBe(1)
    expect(await timeline(people.analyst)).toBe(0)
    for (const reader of [bruna, marcos, caio])
      expect(await feedback.service.receivedBy(reader, people.analyst)).toMatchObject({
        items: [{ giver: { name: 'Caio' }, receiver: { name: 'Bruna' } }],
        recent: null,
      })
    expect(await feedback.service.receivedBy(ana, people.analyst)).toEqual({ items: [], recent: null })
    expect(await feedback.service.receivedBy(marcos, people.peer)).toEqual({ items: [], recent: null })
    expect(await feedback.service.receivedBy(lia, people.analyst)).toEqual({
      items: [],
      recent: { count: 1, days: 60 },
    })
    await expect(
      feedback.service.decideHeard(caio, item?.id ?? '', { choice: 'refuse' }),
    ).rejects.toMatchObject({ code: 'too_late' })
  })

  it('shows no conversation link to a leader who was not in it', async () => {
    await hear('pair', ['caio', 'bruna'], [said('caio', 'bruna', 'A pauta chegou tarde.')])
    const [item] = (await mine(caio)).waiting
    await feedback.service.decideHeard(caio, item?.id ?? '', { choice: 'confirm' })
    const team = (await mine(marcos)).team
    expect(team.find((row) => row.text === 'A pauta chegou tarde.')?.conversationId).toBeNull()
  })

  it('goes away when the giver says it was not feedback, and comes back for an hour', async () => {
    await hear('hall', ['caio', 'bruna'], [said('caio', 'bruna', 'O café acabou.')])
    const [item] = (await mine(caio)).waiting
    const id = item?.id ?? ''
    expect((await feedback.service.decideHeard(caio, id, { choice: 'refuse' })).waiting).toEqual([])
    expect((await feedback.service.decideHeard(caio, id, { choice: 'restore' })).waiting).toHaveLength(1)
    await feedback.service.decideHeard(caio, id, { choice: 'refuse' })
    clock = new Date(clock.getTime() + 59 * 60_000)
    expect(await conversations.heard.eraseRefused()).toBe(0)
    clock = new Date(clock.getTime() + 2 * 60_000)
    expect(await conversations.heard.eraseRefused()).toBe(1)
    await expect(feedback.service.decideHeard(caio, id, { choice: 'restore' })).rejects.toMatchObject({
      code: 'too_late',
    })
    expect((await evidence(people.analyst)).feedbacks).toHaveLength(2)
  })

  it('tells each giver once a day, on a weekday, in one message', async () => {
    slack.sent.length = 0
    await hear('one', ['marcos', 'bruna'], [said('marcos', 'bruna', 'Boa condução da visita.')])
    await hear('two', ['marcos', 'caio'], [said('marcos', 'caio', 'O prazo passou sem aviso.')])
    clock = new Date('2027-03-02T15:00:00Z')
    expect(await conversations.heard.tellGivers()).toBe(0)
    clock = new Date('2027-03-02T20:10:00Z')
    expect(await conversations.heard.tellGivers()).toBe(0)
    noticesTo.add('caio@example.com')
    expect(await conversations.heard.tellGivers()).toBe(0)
    expect(slack.sent).toHaveLength(0)
    noticesTo.add('marcos@example.com')
    expect(await conversations.heard.tellGivers()).toBe(1)
    expect(slack.sent).toHaveLength(1)
    expect(slack.sent[0]).toMatchObject({
      email: 'marcos@example.com',
      text: expect.stringContaining('Você deu feedback para Bruna e Caio?'),
    })
    expect(slack.sent[0]?.text).toContain('https://people.example.com/me/feedback')
    expect(slack.sent[0]?.text).not.toContain('visita')
    await hear('three', ['marcos', 'bruna'], [said('marcos', 'bruna', 'A ata ficou clara.')])
    expect(await conversations.heard.tellGivers()).toBe(0)
    clock = new Date('2027-03-06T20:10:00Z')
    expect(await conversations.heard.tellGivers()).toBe(0)
    clock = new Date('2027-03-08T20:10:00Z')
    expect(await conversations.heard.tellGivers()).toBe(1)
    expect(await conversations.heard.tellGivers()).toBe(0)
  })

  it('keeps what the giver decided when the conversation is read again', async () => {
    const { rows } = await pool.query<{ id: string }>(
      `SELECT id FROM conversations WHERE external_id = 'review'`,
    )
    await pool.query('UPDATE conversations SET rubric_version = NULL WHERE id = $1', [rows[0]?.id])
    const before = (await mine(caio)).given
    const input = {
      source: 'recorder',
      externalId: 'review',
      channel: 'meeting' as const,
      kind: 'other' as const,
      leaderId: null,
      personId: null,
      participantIds: [people.peer, people.analyst, people.manager],
      heldAt: '2027-03-01T15:00:00.000Z',
      minutes: null,
      link: null,
      rubricVersion: null,
    }
    const again = await conversations.store.saveConversation(
      input,
      async () => null,
      async () => [
        {
          position: 0,
          state: 'waiting',
          giverId: people.peer,
          receiverId: people.analyst,
          givenAt: input.heldAt,
          content: 'never stored',
        },
      ],
    )
    expect(again.feedbacks).toMatchObject([{ state: 'confirmed' }])
    expect((await mine(caio)).given).toEqual(before)
  })

  it('delivers without asking when the people team turns the confirmation off', async () => {
    await launches.set('feedback_confirmation', false, people.peopleTeam)
    await hear('direct', ['marcos', 'caio'], [said('marcos', 'caio', 'A revisão ficou ótima.')])
    expect((await mine(caio)).received).toMatchObject([
      { text: 'A revisão ficou ótima.', suggestion: null, where: 'one_on_one' },
    ])
    expect((await mine(marcos)).team.some((item) => item.text === 'A revisão ficou ótima.')).toBe(true)
    expect(await timeline(people.peer)).toBe(0)
    clock = new Date('2027-03-09T20:10:00Z')
    expect(await conversations.heard.tellGivers()).toBe(0)
  })
})
