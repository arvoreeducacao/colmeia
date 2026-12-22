import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoreStore } from '../../core/store.js'
import type { Viewer } from '../../core/types.js'
import type { Pool } from '../../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../../db/test-database.js'
import { createTestVault } from '../../security/testing.js'
import type { FieldVault } from '../../security/vault.js'
import type { ItemInput } from '../content.js'
import { InMemoryLearningRepository } from '../repository.js'
import { createLearningRoutes } from '../routes.js'
import { LearningError, LearningService } from '../service.js'
import { createPostgresSurveyStore, InMemorySurveyStore } from '../survey/store.js'
import { asViewer, employee, ids, memoryPeople, memoryTimeline, peopleTeam, person } from '../testing.js'
import { type ContentView, wasQuick, workdaysWithout } from './model.js'
import { VisitService } from './service.js'
import { createPostgresVisitStore, InMemoryVisitStore, maxVisitSeconds, type VisitStore } from './store.js'

const viewer = (personId: string): Viewer => ({ personId, roles: ['employee'] })
const visitId = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`

const contents: ItemInput[] = [
  {
    kind: 'video',
    title: 'Welcome',
    url: 'https://youtu.be/abcdef12345',
    minutes: 6,
    required: true,
    day: 1,
  },
  { kind: 'material', title: 'Guide', url: 'https://example.com/guide', required: true, day: 1 },
  { kind: 'video', title: 'Areas', url: 'https://youtu.be/abcdef12346', minutes: 10, required: true, day: 5 },
]

async function setup(start = '2026-12-28T13:00:00Z', found = true) {
  let clock = new Date(start)
  const now = () => clock
  const store = new InMemoryVisitStore()
  const learning = new LearningService({
    repository: new InMemoryLearningRepository([]),
    timeline: memoryTimeline(),
    people: memoryPeople([
      person(ids.peopleLead, 'Paula Lima', { startDate: '2020-01-06' }),
      person(ids.ana, 'Ana Costa', { startDate: '2026-12-15' }),
      person(ids.bruno, 'Bruno Reis', { startDate: '2026-12-28', leaderId: ids.ana }),
    ]),
    timeZone: 'America/Sao_Paulo',
    visits: store,
    now,
  })
  const notified: { personId: string; text: string }[] = []
  const visits = new VisitService({
    learning,
    store,
    reminders: new InMemorySurveyStore(),
    notify: async (personId, text) => {
      notified.push({ personId, text })
      return found
    },
    baseUrl: 'https://people.example.com/',
    timeZone: 'America/Sao_Paulo',
    now,
  })
  const { id: trackId } = await learning.createDraft(peopleTeam, {
    title: 'Onboarding',
    type: 'onboarding',
    required: true,
    audience: { kind: 'newcomers', since: '2026-12-01' },
  })
  for (const item of contents) await learning.addItem(peopleTeam, trackId, item)
  await learning.publish(peopleTeam, trackId)
  const items = (await learning.build(peopleTeam, trackId)).items
  const lesson = (index: number) => items[index]?.id ?? ''
  const travel = (to: string) => {
    clock = new Date(to)
  }
  const wait = (seconds: number) => {
    clock = new Date(clock.getTime() + seconds * 1000)
  }
  const watch = async (index: number, visit: number, seconds: number, personId = ids.bruno) => {
    const input = { visitId: visitId(visit), seconds: 0 }
    await visits.record(viewer(personId), trackId, lesson(index), input)
    wait(seconds)
    await visits.record(viewer(personId), trackId, lesson(index), { ...input, seconds })
  }
  return { learning, visits, notified, trackId, lesson, travel, wait, watch }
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

describe('counting the time in each content', () => {
  it('sums the opens and the time, and says where the person stopped', async () => {
    const { visits, trackId, watch } = await setup()
    await watch(0, 1, 120)
    await watch(0, 2, 60)
    const mine = await visits.mine(employee, trackId)
    expect(mine).toMatchObject({ seconds: 180, stoppedAt: 'Welcome', completed: false })
    expect(mine.contents.map(({ title, opens, seconds }) => ({ title, opens, seconds }))).toEqual([
      { title: 'Welcome', opens: 2, seconds: 180 },
      { title: 'Guide', opens: 0, seconds: 0 },
      { title: 'Areas', opens: 0, seconds: 0 },
    ])
  })

  it('never counts more than the time that passed, nor goes back', async () => {
    const { visits, trackId, lesson, wait } = await setup()
    const send = (seconds: number) =>
      visits.record(employee, trackId, lesson(0), { visitId: visitId(1), seconds })
    await send(0)
    wait(10)
    await send(3000)
    expect((await visits.mine(employee, trackId)).seconds).toBe(15)
    await send(2)
    expect((await visits.mine(employee, trackId)).seconds).toBe(15)
    wait(10 * 60 * 60)
    await send(maxVisitSeconds)
    expect((await visits.mine(employee, trackId)).seconds).toBe(maxVisitSeconds)
  })

  it('does not open a content before its day nor take the visit of someone else', async () => {
    const { visits, trackId, lesson, watch } = await setup()
    const early = visits.record(employee, trackId, lesson(2), { visitId: visitId(1), seconds: 0 })
    expect(await code(early)).toBe('locked')
    await watch(0, 2, 30)
    await visits.record(viewer(ids.ana), trackId, lesson(0), { visitId: visitId(2), seconds: 90 })
    expect((await visits.mine(viewer(ids.ana), trackId)).seconds).toBe(0)
    expect((await visits.mine(employee, trackId)).seconds).toBe(30)
  })
})

describe('reading what each person saw', () => {
  it('is only for the people team, not for admins nor the leader', async () => {
    const { visits, trackId } = await setup()
    for (const other of [viewer(ids.ana), { personId: ids.ana, roles: ['employee', 'admin'] } as Viewer]) {
      expect(await code(visits.people(other, trackId))).toBe('forbidden')
      expect(await code(visits.person(other, trackId, ids.bruno))).toBe('forbidden')
      expect(await code(visits.remind(other, trackId))).toBe('forbidden')
    }
  })

  it('tells who stopped, who never opened and who finished too fast', async () => {
    const { learning, visits, trackId, lesson, watch, travel } = await setup()
    await watch(0, 1, 60)
    const listed = async () => {
      const { people } = await visits.people(peopleTeam, trackId)
      return people.find((item) => item.personId === ids.bruno)
    }
    expect(await listed()).toMatchObject({ seconds: 60, idleDays: 0, stalled: false, quick: false })
    const everyone = await learning.people(peopleTeam, trackId)
    expect(everyone.people.map((item) => item.stage)).toEqual(['in_progress', 'not_started'])
    const team = await learning.people(viewer(ids.ana), trackId, 'team')
    expect(team.people.map((item) => item.stage)).toEqual(['not_started'])
    travel('2026-12-31T13:00:00Z')
    expect(await listed()).toMatchObject({ idleDays: 3, stalled: true })
    travel('2027-01-04T13:00:00Z')
    await watch(2, 2, 30)
    for (const index of [0, 1, 2]) await learning.complete(employee, trackId, lesson(index), {})
    expect(await listed()).toMatchObject({ seconds: 90, idleDays: null, stalled: false, quick: true })
    const { people } = await visits.people(peopleTeam, trackId)
    expect(people.find((item) => item.personId === ids.ana)).toMatchObject({ seconds: null, lastAt: null })
  })

  it('calls it fast only when the time was measured before the person finished', () => {
    const opened = '2026-12-28T13:00:00.000Z'
    const quick = (seconds: number, done: string, extra: Partial<ContentView> = {}) => {
      const video = { lessonId: 'v', required: true, kind: 'video', minutes: 10, firstAt: opened, seconds }
      return wasQuick([{ ...video, ...extra } as ContentView], new Map([['v', done]]))
    }
    const later = '2026-12-28T13:01:00.000Z'
    expect(quick(299, later)).toBe(true)
    expect(quick(300, later)).toBe(false)
    expect(quick(20, later, { firstAt: null })).toBe(false)
    expect(quick(20, '2026-12-10T12:00:00.000Z')).toBe(false)
    expect(quick(20, later, { kind: 'material', minutes: null })).toBe(false)
  })
})

describe('reminding', () => {
  it('sends the next content once a day, to one person or to everyone who did not finish', async () => {
    const { visits, trackId, notified } = await setup()
    expect(await visits.remind(peopleTeam, trackId, ids.bruno)).toEqual({ sent: 1, failed: 0 })
    expect(notified[0]?.text).toContain('Welcome')
    expect(notified[0]?.text).toContain(`https://people.example.com/me/tracks?track=${trackId}`)
    expect(await visits.remind(peopleTeam, trackId)).toEqual({ sent: 1, failed: 0 })
    expect(notified.map((item) => item.personId)).toEqual([ids.bruno, ids.ana])
    expect((await visits.person(peopleTeam, trackId, ids.bruno)).remindedOn).toBe('2026-12-28')
  })

  it('reminds alone a newcomer after two workdays without opening anything, once per stop', async () => {
    const { visits, notified, watch, travel } = await setup()
    await watch(0, 1, 60)
    travel('2026-12-30T13:00:00Z')
    expect(await visits.remindIdle()).toEqual({ sent: 0, failed: 0 })
    travel('2026-12-31T08:00:00Z')
    expect(await visits.remindIdle()).toEqual({ sent: 0, failed: 0 })
    travel('2026-12-31T13:00:00Z')
    expect(await visits.remindIdle()).toEqual({ sent: 1, failed: 0 })
    expect(notified.map((item) => item.personId)).toEqual([ids.bruno])
    travel('2027-01-08T13:00:00Z')
    expect(await visits.remindIdle()).toEqual({ sent: 0, failed: 0 })
    await watch(1, 2, 60)
    travel('2027-01-13T13:00:00Z')
    expect(await visits.remindIdle()).toEqual({ sent: 1, failed: 0 })
    travel('2027-02-10T13:00:00Z')
    expect(await visits.remindIdle()).toEqual({ sent: 0, failed: 0 })
  })

  it('does not count the weekend', () => {
    expect(workdaysWithout('2027-01-08', '2027-01-11')).toBe(0)
    expect(workdaysWithout('2027-01-08', '2027-01-13')).toBe(2)
  })
})

describe('the visit routes', () => {
  it('takes the visit, checks the body and answers the person', async () => {
    const { learning, visits, trackId, lesson } = await setup()
    const app = asViewer(createLearningRoutes(learning, undefined, visits), employee)
    const send = (payload: unknown) =>
      app.request(`/tracks/${trackId}/lessons/${lesson(0)}/visits`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
    expect((await send({ visitId: 'x', seconds: 0 })).status).toBe(400)
    expect((await send({ visitId: visitId(1), seconds: -1 })).status).toBe(400)
    expect((await send({ visitId: visitId(1), seconds: 0 })).status).toBe(200)
    expect((await app.request(`/me/tracks/${trackId}/visits`)).status).toBe(200)
    expect((await app.request(`/tracks/${trackId}/visits`)).status).toBe(403)
    const team = asViewer(createLearningRoutes(learning, undefined, visits), peopleTeam)
    expect((await team.request(`/tracks/${trackId}/visits/nobody`)).status).toBe(404)
    expect((await team.request(`/tracks/${trackId}/visits/${ids.bruno}`)).status).toBe(200)
  })
})

describe.skipIf(!testDatabaseUrl)('the visits in Postgres', () => {
  let pool: Pool
  let store: VisitStore
  let close: () => Promise<void>
  let vault: FieldVault
  const personId = ids.ana

  beforeAll(async () => {
    const database = await openTestDatabase()
    pool = database.pool
    close = database.close
    vault = await createTestVault(pool)
    await new CoreStore(pool, vault).upsertPerson(person(personId, 'Ana Costa'))
    store = createPostgresVisitStore(pool)
  })

  afterAll(async () => {
    await close()
  })

  it('keeps the same rules as the memory store', async () => {
    const visit = { id: visitId(1), personId, trackId: 'onboarding', lessonId: 'welcome' }
    expect(await store.touch(visit, 0, '2026-12-28T13:00:00.000Z')).toBe(false)
    await store.open(visit, '2026-12-28T13:00:00.000Z')
    await store.open({ ...visit, id: visitId(2) }, '2026-12-28T14:00:00.000Z')
    expect(await store.touch(visit, 9000, '2026-12-28T13:01:00.000Z')).toBe(true)
    expect(await store.touch(visit, 1, '2026-12-28T13:00:30.000Z')).toBe(true)
    expect(await store.touch({ ...visit, personId: ids.caio }, 9, '2026-12-28T13:01:00.000Z')).toBe(false)
    const total = {
      personId,
      trackId: 'onboarding',
      lessonId: 'welcome',
      opens: 2,
      seconds: 65,
      firstAt: '2026-12-28T13:00:00.000Z',
      lastAt: '2026-12-28T14:00:00.000Z',
    }
    expect(await store.totals()).toEqual([total])
    expect(await store.totals(personId)).toEqual([total])
    expect(await store.totals(ids.caio)).toEqual([])
  })

  it('claims an automatic reminder once', async () => {
    const reminders = createPostgresSurveyStore(pool, vault)
    const note = { personId, trackId: 'onboarding', lessonId: '', sentAt: '2026-12-28T12:00:00.000Z' }
    expect(await reminders.addReminder(note, null)).toBe(true)
    expect(await reminders.addReminder(note, null)).toBe(false)
    expect(await reminders.reminders({ trackId: 'onboarding', lessonId: '' })).toHaveLength(1)
  })
})
