import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createFakeGateway, type FakeGateway } from '../agents/fake-gateway.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { LaunchStore } from '../launches/store.js'
import { createTestVault } from '../security/testing.js'
import { createFakeSlackDirect, type FakeSlackDirect } from '../slack/testing.js'
import { createFeedbackModule, type FeedbackModule } from './index.js'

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

const viewer = (personId: string): Viewer => ({ personId, roles: ['employee'] })
const bruna = viewer(people.analyst)
const caio = viewer(people.peer)
const marcos = viewer(people.manager)

describe.skipIf(!testDatabaseUrl)('feedback between people', () => {
  let pool: Pool
  let close: () => Promise<void>
  let launches: LaunchStore
  let slack: FakeSlackDirect
  let gateway: FakeGateway
  let feedback: FeedbackModule
  const links: { subjectRef: string; personId: string }[] = []
  let clock = new Date('2027-03-01T12:00:00Z')

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.manager, 'Marcos', people.ceo))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peer, 'Caio', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    launches = new LaunchStore(pool)
    gateway = createFakeGateway()
    slack = createFakeSlackDirect()
    feedback = createFeedbackModule({
      heard: {
        mine: async () => ({ waiting: [], received: [], given: [], team: [] }),
        decide: async () => 'not_found',
        recentCount: async () => 0,
        waitingCount: async () => 0,
      },
      pool,
      core,
      vault,
      gateway,
      launches,
      slack: {
        direct: slack,
        threads: {
          async link(thread) {
            links.push({ subjectRef: thread.subjectRef, personId: thread.personId })
          },
        },
      },
      baseUrl: 'https://people.example.com',
      now: () => clock,
    })
  })

  beforeEach(() => {
    slack.sent.length = 0
  })

  afterAll(async () => {
    await close()
  })

  it('does nothing until Gente switches it on', async () => {
    await expect(feedback.service.ask(bruna, { giverId: people.peer })).rejects.toMatchObject({
      code: 'not_launched',
    })
    expect((await feedback.service.mine(bruna)).enabled).toBe(false)
    expect(await feedback.service.suggestAfterNote(people.analyst)).toBe(false)
    expect(slack.sent).toEqual([])
  })

  it('asks the giver in Slack, shapes the notes into SBI and delivers only after the ok', async () => {
    await launches.set('peer_feedback', true, people.peopleTeam)
    const mine = await feedback.service.ask(bruna, { giverId: people.peer, topic: 'o lançamento do app' })
    expect(mine.open).toMatchObject([{ giver: { name: 'Caio' }, status: 'asked' }])
    expect(slack.sent).toEqual([
      expect.objectContaining({
        email: 'caio@example.com',
        text: expect.stringContaining('Bruna pediu um feedback seu sobre o lançamento do app'),
      }),
    ])
    const id = (links.at(-1)?.subjectRef ?? '').slice('feedback:'.length)

    gateway.answer('feedback.shape_sbi', {
      situation: null,
      behavior: 'Bruna conduziu a revisão.',
      impact: null,
      question: 'Quando foi e qual foi o efeito?',
    })
    const partial = await feedback.service.reply(caio, id, 'Ela conduziu a revisão')
    expect(partial).toMatchObject({
      status: 'asked',
      messages: [{ text: 'Quando foi e qual foi o efeito?' }],
    })

    gateway.answer('feedback.shape_sbi', {
      situation: 'Na revisão do lançamento, na terça.',
      behavior: 'Bruna trouxe os riscos antes de todo mundo.',
      impact: 'O time adiou um passo arriscado e evitou retrabalho.',
      question: null,
    })
    expect(await feedback.service.reply(bruna, id, 'eu mesma')).toMatchObject({
      messages: [{ text: 'Esta conversa é com outra pessoa.' }],
    })
    const preview = await feedback.service.reply(caio, id, 'Foi na terça, e o time evitou retrabalho')
    expect(preview.status).toBe('confirming')
    expect(preview.messages[0]?.text).toContain(
      '*Comportamento:* Bruna trouxe os riscos antes de todo mundo.',
    )
    const prompt = gateway.calls.at(-1)?.prompt ?? ''
    expect(prompt).toContain('Ela conduziu a revisão\nFoi na terça')
    expect((await feedback.service.mine(bruna)).received).toEqual([])
    expect((await feedback.service.mine(bruna)).open).toMatchObject([{ id, status: 'asked' }])
    expect((await feedback.service.mine(marcos)).team).toEqual([])
    expect(await feedback.service.waitingCount(caio)).toBe(1)
    expect((await feedback.service.mine(caio)).waiting).toMatchObject([
      {
        source: 'written',
        leader: { name: 'Marcos' },
        sbi: { behavior: 'Bruna trouxe os riscos antes de todo mundo.' },
      },
    ])

    slack.sent.length = 0
    expect(await feedback.service.choose(caio, id, 'send')).toMatchObject({
      status: 'delivered',
      forget: true,
    })
    expect(slack.sent).toEqual([
      expect.objectContaining({
        email: 'bruna@example.com',
        text: expect.stringContaining('Chegou um feedback de Caio'),
      }),
    ])
    expect(slack.sent[0]?.text).not.toContain('riscos')
    const received = (await feedback.service.mine(bruna)).received
    expect(received).toMatchObject([
      {
        giver: { name: 'Caio' },
        sbi: { situation: 'Na revisão do lançamento, na terça.' },
      },
    ])
  })

  it('shows a delivered feedback to who gave it and to the direct leader, and to nobody else', async () => {
    expect((await feedback.service.mine(marcos)).team).toMatchObject([
      { receiver: { name: 'Bruna' }, giver: { name: 'Caio' }, sbi: expect.any(Object) },
    ])
    expect((await feedback.service.mine(caio)).given).toMatchObject([{ receiver: { name: 'Bruna' } }])
    for (const other of [people.ceo, people.peopleTeam]) {
      const seen = await feedback.service.mine(viewer(other))
      expect([seen.received, seen.given, seen.team]).toEqual([[], [], []])
    }
    expect(await feedback.service.recentCount(people.analyst)).toBe(1)
  })

  it('opens a conversation in Slack to give feedback, lets the giver discard, undo, edit and deliver it', async () => {
    gateway.answer('feedback.intent', { intent: 'give', person: 'marcos', topic: null })
    const started = await feedback.service.start(caio, 'quero dar um feedback para o Marcos')
    expect(started).toMatchObject({
      status: 'asked',
      messages: [{ text: expect.stringContaining('o que Marcos fez') }],
    })
    const id = started.subjectRef.slice('feedback:'.length)
    expect(await feedback.service.awaitingReply(id)).toBe(true)
    await expect(feedback.service.decide(caio, id, { choice: 'discard' })).rejects.toMatchObject({
      code: 'invalid_input',
    })
    await feedback.service.reply(
      caio,
      id,
      'Na reunião de terça ele trouxe os riscos e o time evitou retrabalho',
    )
    await expect(feedback.service.decide(bruna, id, { choice: 'send' })).rejects.toMatchObject({
      code: 'not_found',
    })
    const mine = await feedback.service.decide(caio, id, { choice: 'discard' })
    expect(mine.waiting).toEqual([])
    expect(await feedback.service.awaitingReply(id)).toBe(false)
    const back = await feedback.service.decide(caio, id, { choice: 'restore' })
    expect(back.waiting).toMatchObject([{ id }])
    slack.sent.length = 0
    await feedback.service.decide(caio, id, {
      choice: 'send',
      sbi: {
        situation: 'Na reunião de terça.',
        behavior: 'Marcos trouxe os riscos cedo.',
        impact: 'Evitamos retrabalho.',
      },
    })
    expect(slack.sent.map((item) => item.email)).toEqual(['marcos@example.com'])
    expect((await feedback.service.mine(marcos)).received).toMatchObject([
      { sbi: { behavior: 'Marcos trouxe os riscos cedo.' } },
    ])
    await expect(feedback.service.decide(caio, id, { choice: 'restore' })).rejects.toMatchObject({
      code: 'invalid_input',
    })
  })

  it('starts nothing when the message only talks about a feedback', async () => {
    gateway.answer('feedback.intent', { intent: 'none', person: 'bruna', topic: null })
    const before = (await feedback.service.mine(caio)).open.length
    const started = await feedback.service.start(caio, 'alinhei com o Marcos o feedback da Bruna')
    expect(started).toMatchObject({
      subjectRef: '',
      forget: true,
      messages: [{ text: expect.stringContaining('Não comecei nenhum feedback') }],
    })
    expect((await feedback.service.mine(caio)).open).toHaveLength(before)
  })

  it('erases a discarded text once the hour to undo has passed, and keeps only who, when and the state', async () => {
    gateway.answer('feedback.intent', { intent: 'give', person: 'bruna', topic: 'a revisão' })
    const started = await feedback.service.start(marcos, 'quero dar um feedback para a Bruna')
    const id = started.subjectRef.slice('feedback:'.length)
    await feedback.service.reply(marcos, id, 'Na revisão de terça ela trouxe os riscos e evitamos retrabalho')
    await feedback.service.decide(marcos, id, { choice: 'discard' })
    const sealed = async () =>
      (
        await pool.query<{ content: string | null; draft: string | null }>(
          'SELECT content, draft FROM peer_feedbacks WHERE id = $1',
          [id],
        )
      ).rows[0]
    clock = new Date(clock.getTime() + 59 * 60 * 1000)
    expect(await feedback.service.eraseDiscarded()).toBe(0)
    expect((await sealed())?.content).not.toBeNull()
    clock = new Date(clock.getTime() + 2 * 60 * 1000)
    expect(await feedback.service.eraseDiscarded()).toBe(1)
    expect(await sealed()).toEqual({ content: null, draft: null })
    await expect(feedback.service.decide(marcos, id, { choice: 'restore' })).rejects.toMatchObject({
      code: 'invalid_input',
    })
    expect((await feedback.service.mine(marcos)).waiting).toEqual([])
    expect(await feedback.service.eraseDiscarded()).toBe(0)
  })

  it('suggests asking for feedback after a 1:1 note, at most once a month', async () => {
    expect(await feedback.service.suggestAfterNote(people.peer)).toBe(true)
    expect(await feedback.service.suggestAfterNote(people.peer)).toBe(false)
    expect(slack.sent.map((item) => item.email)).toEqual(['caio@example.com'])
  })
})
