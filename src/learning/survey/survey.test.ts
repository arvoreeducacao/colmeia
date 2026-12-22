import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AgentActionLog } from '../../agents/actions.js'
import { createFakeGateway } from '../../agents/fake-gateway.js'
import { CoreStore } from '../../core/store.js'
import type { Viewer } from '../../core/types.js'
import type { Pool } from '../../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../../db/test-database.js'
import { createTestVault } from '../../security/testing.js'
import type { ItemInput } from '../content.js'
import { InMemoryLearningRepository } from '../repository.js'
import { createLearningRoutes } from '../routes.js'
import { LearningError, LearningService } from '../service.js'
import { asViewer, employee, ids, memoryPeople, memoryTimeline, peopleTeam, person } from '../testing.js'
import type { SurveyValues } from './model.js'
import { SurveyService } from './service.js'
import { createPostgresSurveyStore, InMemorySurveyStore, type SurveyStore } from './store.js'

const survey: ItemInput = {
  kind: 'survey',
  title: 'Integration survey',
  required: true,
  day: 5,
  questions: [
    { text: 'I knew the plan of each day', kind: 'score' },
    { text: 'What would you change?', kind: 'text' },
  ],
}

const log = { record: async () => ({}) } as unknown as AgentActionLog
const viewer = (personId: string): Viewer => ({ personId, roles: ['employee'] })

async function setup(options: { themes?: unknown; notify?: (id: string) => boolean } = {}) {
  const store = new InMemorySurveyStore()
  let clock = new Date('2026-12-22T12:00:00Z')
  const now = () => clock
  const learning = new LearningService({
    repository: new InMemoryLearningRepository([]),
    timeline: memoryTimeline(),
    people: memoryPeople([
      person(ids.peopleLead, 'Paula Lima', { startDate: '2020-01-06' }),
      person(ids.ana, 'Ana Costa', { startDate: '2026-12-10' }),
      person(ids.bruno, 'Bruno Reis', { startDate: '2026-12-14' }),
      person(ids.caio, 'Caio Melo', { startDate: '2026-12-21' }),
    ]),
    timeZone: 'America/Sao_Paulo',
    surveys: store,
    now,
  })
  const notified: { personId: string; text: string }[] = []
  const gateway = createFakeGateway({ onboarding_survey_themes: options.themes ?? { themes: [] } })
  const surveys = new SurveyService({
    learning,
    store,
    gateway,
    actions: log,
    notify: async (personId, text) => {
      notified.push({ personId, text })
      return options.notify?.(personId) ?? true
    },
    baseUrl: 'https://people.example.com/',
    timeZone: 'America/Sao_Paulo',
    now,
  })
  const { id } = await learning.createDraft(peopleTeam, {
    title: 'Onboarding',
    type: 'onboarding',
    required: true,
    audience: { kind: 'newcomers', since: '2026-12-01' },
  })
  const build = await learning.addItem(peopleTeam, id, survey)
  await learning.publish(peopleTeam, id)
  const item = build.items[0]
  if (!item) throw new Error('the survey was not added')
  const [score, text] = item.questions.map((question) => question.id) as [string, string]
  const send = (personId: string, values: SurveyValues) =>
    learning.complete(viewer(personId), id, item.id, {}, [], values)
  return {
    learning,
    surveys,
    store,
    notified,
    trackId: id,
    lessonId: item.id,
    score,
    text,
    send,
    travel: (date: string) => {
      clock = new Date(`${date}T12:00:00Z`)
    },
  }
}

const code = async (work: Promise<unknown>) => {
  try {
    await work
  } catch (error) {
    if (error instanceof LearningError) return error.code
    throw error
  }
  return null
}

describe('answering the survey', () => {
  it('takes one answer per person, with every score', async () => {
    const context = await setup()
    const { send, score, text } = context
    expect(await code(send(ids.bruno, { [text]: 'More time' }))).toBe('invalid_survey')
    expect(await code(send(ids.bruno, { [score]: 'five' }))).toBe('invalid_survey')
    expect((await send(ids.bruno, { [score]: 4, [text]: '' })).trackCompleted).toBe(true)
    expect(await code(send(ids.bruno, { [score]: 1 }))).toBe('already_answered')
    const view = await context.learning.lesson(employee, context.trackId, context.lessonId)
    expect(view.done).toBe(true)
    const report = await context.surveys.report(peopleTeam, context.trackId, context.lessonId)
    expect(report.answers).toEqual([
      { personId: ids.bruno, name: 'Bruno Reis', answeredOn: '2026-12-22', values: { [score]: 4 } },
    ])
  })

  it('stays closed before its day', async () => {
    const { send, score } = await setup()
    expect(await code(send(ids.caio, { [score]: 4 }))).toBe('locked')
  })

  it('keeps the answers when a question is corrected', async () => {
    const context = await setup()
    await context.send(ids.bruno, { [context.score]: 5 })
    const edited = await context.learning.editItem(peopleTeam, context.trackId, context.lessonId, {
      ...survey,
      questions: [
        { id: context.score, text: 'I knew what came next', kind: 'score' },
        { text: 'Anything else?', kind: 'text' },
      ],
    } as ItemInput)
    expect(edited.items[0]?.questions[0]).toEqual({
      id: context.score,
      text: 'I knew what came next',
      kind: 'score',
    })
    const report = await context.surveys.report(peopleTeam, context.trackId, context.lessonId)
    expect(report.answers[0]?.values[context.score]).toBe(5)
  })
})

describe('reading the survey', () => {
  it('is only for the people team, not for admins nor leaders', async () => {
    const { surveys, trackId, lessonId } = await setup()
    for (const roles of [['employee'], ['employee', 'admin']] as Viewer['roles'][]) {
      const other = { personId: ids.peopleLead, roles }
      expect(await code(surveys.report(other, trackId, lessonId))).toBe('forbidden')
      expect(await code(surveys.themes(other, trackId, lessonId))).toBe('forbidden')
      expect(await code(surveys.remind(other, trackId, lessonId))).toBe('forbidden')
    }
  })

  it('lists who has the survey open and did not answer', async () => {
    const { surveys, trackId, lessonId, send, score } = await setup()
    await send(ids.bruno, { [score]: 5 })
    const report = await surveys.report(peopleTeam, trackId, lessonId)
    expect(report.pending).toEqual([
      { personId: ids.ana, name: 'Ana Costa', openedOn: '2026-12-14', remindedOn: null },
    ])
  })

  it('reminds each person once a day and keeps who was not found', async () => {
    const context = await setup({ notify: (personId) => personId === ids.ana })
    const { surveys, trackId, lessonId, notified } = context
    expect(await surveys.remind(peopleTeam, trackId, lessonId)).toEqual({ sent: 1, failed: 1 })
    expect(notified[0]?.text).toContain(`https://people.example.com/me/tracks/${trackId}/lessons/${lessonId}`)
    expect(await surveys.remind(peopleTeam, trackId, lessonId)).toEqual({ sent: 0, failed: 1 })
    context.travel('2026-12-23')
    expect(await surveys.remind(peopleTeam, trackId, lessonId)).toEqual({ sent: 1, failed: 1 })
  })

  it('counts the people of each theme and drops what only one person said', async () => {
    const context = await setup({
      themes: {
        themes: [
          { text: 'Agenda cheia.', answers: [3] },
          { text: 'Equipamento atrasado.', answers: [1, 2, 2, 9] },
        ],
      },
    })
    const { surveys, trackId, lessonId, send, score, text } = context
    await send(ids.ana, { [score]: 3, [text]: 'Laptop late' })
    await send(ids.bruno, { [score]: 3, [text]: 'Laptop late too' })
    expect(await surveys.themes(peopleTeam, trackId, lessonId)).toEqual({ answers: 2, themes: [] })
    context.travel('2026-12-28')
    await send(ids.caio, { [score]: 3, [text]: 'Too many meetings' })
    expect(await surveys.themes(peopleTeam, trackId, lessonId)).toEqual({
      answers: 3,
      themes: [{ text: 'Equipamento atrasado.', people: 2 }],
    })
  })

  it('answers over http', async () => {
    const { learning, surveys, trackId, lessonId, score } = await setup()
    const routes = createLearningRoutes(learning, surveys)
    const path = `/tracks/${trackId}/lessons/${lessonId}/complete`
    const post = (body: unknown) =>
      asViewer(routes, employee).request(path, { method: 'POST', body: JSON.stringify(body) })
    expect((await post({ answers: {}, survey: { [score]: 9 } })).status).toBe(400)
    expect((await post({ answers: {}, survey: {} })).status).toBe(422)
    expect((await post({ answers: {}, survey: { [score]: 4 } })).status).toBe(200)
    expect((await post({ answers: {}, survey: { [score]: 4 } })).status).toBe(409)
    const report = `/tracks/${trackId}/surveys/${lessonId}`
    expect((await asViewer(routes, employee).request(report)).status).toBe(403)
    expect((await asViewer(routes, peopleTeam).request(report)).status).toBe(200)
  })
})

describe.skipIf(!testDatabaseUrl)('postgres survey store', () => {
  let pool: Pool
  let close: () => Promise<void>
  let store: SurveyStore
  const lesson = { trackId: 'onboarding', lessonId: 'survey' }
  const reader = { personId: ids.peopleLead, purpose: 'test' }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    await core.upsertPerson(person(ids.peopleLead, 'Paula Teste'))
    await core.upsertPerson(person(ids.ana, 'Ana Teste'))
    store = createPostgresSurveyStore(pool, vault)
  })

  afterAll(async () => {
    await close()
  })

  it('seals the answers and keeps the first one', async () => {
    const answeredAt = '2026-12-22T12:00:00.000Z'
    await store.save({ ...lesson, personId: ids.ana, values: { q1: 4, q2: 'More time' }, answeredAt })
    await store.save({ ...lesson, personId: ids.ana, values: { q1: 1 }, answeredAt })
    expect(await store.answers(reader, lesson)).toEqual([
      { ...lesson, personId: ids.ana, values: { q1: 4, q2: 'More time' }, answeredAt },
    ])
    expect(await store.answered(lesson)).toEqual(new Map([[ids.ana, answeredAt]]))
    const { rows } = await pool.query('SELECT answers FROM learning_survey_answers')
    expect(rows[0].answers).not.toContain('More time')
  })

  it('replaces the themes and keeps every reminder', async () => {
    expect(await store.themes(reader, lesson)).toBeNull()
    await store.saveThemes(lesson, { count: 3, themes: [] })
    await store.saveThemes(lesson, { count: 4, themes: [{ text: 'Late laptop.', people: 2 }] })
    expect(await store.themes(reader, lesson)).toEqual({
      count: 4,
      themes: [{ text: 'Late laptop.', people: 2 }],
    })
    const sentAt = '2026-12-22T13:00:00.000Z'
    await store.addReminder({ ...lesson, personId: ids.ana, sentAt }, ids.peopleLead)
    expect(await store.reminders(lesson)).toEqual([{ ...lesson, personId: ids.ana, sentAt }])
  })
})
