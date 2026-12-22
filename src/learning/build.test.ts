import { describe, expect, it } from 'vitest'
import type { Person } from '../core/types.js'
import { builtInTrackTypes, defaultTrackTypeId, type ItemInput, type Track } from './content.js'
import { InMemoryLearningRepository } from './repository.js'
import { createLearningRoutes } from './routes.js'
import { LearningError, LearningService } from './service.js'
import {
  asViewer,
  employee,
  ids,
  memoryPeople,
  memoryTimeline,
  peopleTeam,
  person,
  risky,
  sampleTrack,
} from './testing.js'

const today = '2026-12-22'

function setup(options: { bruno?: Partial<Person>; tracks?: Track[] } = {}) {
  const repository = new InMemoryLearningRepository(options.tracks ?? [sampleTrack()])
  const timeline = memoryTimeline()
  let clock = new Date(`${today}T12:00:00Z`)
  let count = 0
  const service = new LearningService({
    repository,
    timeline,
    people: memoryPeople([
      person(ids.peopleLead, 'Paula Lima'),
      person(ids.bruno, 'Bruno Reis', { startDate: today, ...options.bruno }),
      person(ids.ana, 'Ana Costa'),
    ]),
    timeZone: 'America/Sao_Paulo',
    now: () => clock,
    newId: () => {
      count += 1
      return `0000000-id${count}`
    },
  })
  return {
    service,
    repository,
    timeline,
    travel: (date: string) => {
      clock = new Date(`${date}T12:00:00Z`)
    },
  }
}

const details = {
  title: 'Onboarding da Empresa',
  type: 'onboarding',
  required: true,
  audience: { kind: 'newcomers' as const, since: today },
}

const video = (overrides: Partial<Extract<ItemInput, { kind: 'video' }>> = {}): ItemInput => ({
  kind: 'video',
  title: 'Boas-vindas',
  url: 'https://www.youtube.com/watch?v=abc',
  minutes: 6,
  required: true,
  day: 1,
  ...overrides,
})

const material = (overrides: Partial<Extract<ItemInput, { kind: 'material' }>> = {}): ItemInput => ({
  kind: 'material',
  title: 'Guia da primeira semana',
  url: 'https://example.com/guide',
  required: false,
  day: 1,
  ...overrides,
})

const code = async (work: Promise<unknown>) => {
  try {
    await work
  } catch (error) {
    if (error instanceof LearningError) return error.code
    throw error
  }
  return null
}

async function published(context: ReturnType<typeof setup>, items: ItemInput[]) {
  const { id } = await context.service.createDraft(peopleTeam, details)
  let build = await context.service.build(peopleTeam, id)
  for (const item of items) build = await context.service.addItem(peopleTeam, id, item)
  await context.service.publish(peopleTeam, id)
  return { id, items: build.items }
}

describe('building a track', () => {
  it('starts as an empty draft that only the people team sees', async () => {
    const context = setup()
    const { id } = await context.service.createDraft(peopleTeam, details)
    expect(id).toBe('onboarding-da-empresa')
    const build = await context.service.build(peopleTeam, id)
    expect(build).toMatchObject({ draft: true, items: [], people: 1 })
    expect((await context.service.mine(employee)).tracks.map((track) => track.id)).toEqual(['basics'])
    expect(await context.service.catalog()).toEqual([
      { id: 'basics', title: 'Básico', type: defaultTrackTypeId },
    ])
    const listed = (await context.service.overview(peopleTeam)).find((track) => track.id === id)
    expect(listed).toMatchObject({ draft: true, order: 'free', people: 0 })
  })

  it('takes a due date when it is created and changes it later', async () => {
    const context = setup()
    const { id } = await context.service.createDraft(peopleTeam, { ...details, dueOn: '2027-01-08' })
    expect((await context.service.build(peopleTeam, id)).dueOn).toBe('2027-01-08')
    expect((await context.service.saveDetails(peopleTeam, id, details)).dueOn).toBe('2027-01-08')
    expect((await context.service.saveDetails(peopleTeam, id, { ...details, dueOn: null })).dueOn).toBeNull()
    expect(await code(context.service.saveDetails(peopleTeam, id, { ...details, dueOn: '08/01/2027' }))).toBe(
      'invalid_steps',
    )
  })

  it.each(builtInTrackTypes.map((type) => type.id))(
    'creates a draft of the built-in type %s',
    async (type) => {
      const context = setup()
      const { id } = await context.service.createDraft(peopleTeam, { ...details, type })
      expect(await context.service.build(peopleTeam, id)).toMatchObject({ type, draft: true })
    },
  )

  it('does not publish an empty track nor empty a published one', async () => {
    const context = setup()
    const { id } = await context.service.createDraft(peopleTeam, details)
    expect(await code(context.service.publish(peopleTeam, id))).toBe('empty_track')
    const build = await context.service.addItem(peopleTeam, id, video())
    await context.service.publish(peopleTeam, id)
    expect(await code(context.service.removeItem(peopleTeam, id, build.items[0]?.id ?? ''))).toBe(
      'empty_track',
    )
  })

  it('keeps the e-mails of the track after the content they follow when the content changes', async () => {
    const context = setup()
    const { id, items } = await published(context, [video(), material(), video({ title: 'As áreas' })])
    const email = (name: string) => ({
      id: name,
      kind: 'email' as const,
      title: name,
      email: { type: 'plain' as const, subject: name, body: ['Olá'] },
    })
    const track = await context.service.track(peopleTeam, id)
    const [unit] = track.units
    if (!unit) throw new Error('missing unit')
    const [one, two, three] = unit.steps
    if (!one || !two || !three) throw new Error('missing contents')
    await context.service.saveTrack(peopleTeam, {
      ...track,
      units: [{ ...unit, steps: [email('start'), one, two, email('middle'), three, email('end')] }],
    })
    const order = async () =>
      (await context.service.track(peopleTeam, id)).units.flatMap((item) => item.steps.map((step) => step.id))
    await context.service.removeItem(peopleTeam, id, items[1]?.id ?? '')
    expect(await order()).toEqual(['start', one.id, 'middle', three.id, 'end'])
    await context.service.addItem(peopleTeam, id, material({ title: 'Outro guia' }))
    expect((await order()).slice(0, 5)).toEqual(['start', one.id, 'middle', three.id, 'end'])
  })

  it('opens each content on its day, counted from the start date', async () => {
    const context = setup()
    const { id, items } = await published(context, [
      video(),
      material(),
      video({ title: 'As áreas', day: 5 }),
    ])
    const path = async () => (await context.service.mine(employee)).tracks.find((track) => track.id === id)
    expect((await path())?.units[0]?.lessons).toMatchObject([
      { state: 'now', opensOn: null },
      { state: 'open', required: false },
      { state: 'locked', opensOn: '2026-12-26' },
    ])
    const last = items[2]?.id ?? ''
    expect(await code(context.service.lesson(employee, id, last))).toBe('locked')
    context.travel('2026-12-26')
    expect((await context.service.lesson(employee, id, last)).lesson.video?.url).toBe(
      'https://www.youtube.com/watch?v=abc',
    )
  })

  it('completes with the required contents only', async () => {
    const context = setup()
    const { id, items } = await published(context, [material(), video()])
    const done = await context.service.complete(employee, id, items[1]?.id ?? '', {})
    expect(done).toMatchObject({ trackCompleted: true, track: { done: 1, total: 1, completed: true } })
    expect(context.timeline.events.map((event) => event.summary)).toEqual([
      'Concluiu a trilha Onboarding da Empresa',
    ])
    const certificate = await context.service.certificate(employee, id)
    expect(certificate).toMatchObject({ completedOn: today, units: [] })
  })

  it('counts who already worked here out of a track for newcomers', async () => {
    const context = setup({ bruno: { startDate: '2026-12-21' } })
    const { id } = await published(context, [video()])
    expect((await context.service.mine(employee)).tracks.map((track) => track.id)).not.toContain(id)
  })

  it('edits, moves inside the day and removes a content', async () => {
    const context = setup()
    const { id } = await context.service.createDraft(peopleTeam, details)
    await context.service.addItem(peopleTeam, id, video({ title: 'Um' }))
    await context.service.addItem(peopleTeam, id, video({ title: 'Outro dia', day: 3 }))
    const build = await context.service.addItem(peopleTeam, id, video({ title: 'Dois' }))
    const last = build.items[2]?.id ?? ''
    const moved = await context.service.moveItem(peopleTeam, id, last, -1)
    expect(moved.items.map((item) => item.title)).toEqual(['Dois', 'Outro dia', 'Um'])
    const edited = await context.service.editItem(peopleTeam, id, last, video({ title: 'Novo', minutes: 9 }))
    expect(edited.items[0]).toMatchObject({ id: last, title: 'Novo', minutes: 9 })
    expect(await code(context.service.editItem(peopleTeam, id, last, material()))).toBe('invalid_steps')
    expect((await context.service.removeItem(peopleTeam, id, last)).items).toHaveLength(2)
  })

  it('discards a draft and never a published track', async () => {
    const context = setup()
    const { id } = await context.service.createDraft(peopleTeam, details)
    await context.service.discardDraft(peopleTeam, id)
    expect(await code(context.service.build(peopleTeam, id))).toBe('not_found')
    const other = await published(context, [video()])
    expect(await code(context.service.discardDraft(peopleTeam, other.id))).toBe('invalid_steps')
  })

  it('previews the whole track without an audience', async () => {
    const context = setup()
    const { id } = await context.service.createDraft(peopleTeam, details)
    const build = await context.service.addItem(peopleTeam, id, video({ day: 40 }))
    const itemId = build.items[0]?.id ?? ''
    expect((await context.service.preview(peopleTeam, id)).units[0]?.lessons[0]?.state).toBe('now')
    expect((await context.service.previewLesson(peopleTeam, id, itemId)).lesson.title).toBe('Boas-vindas')
    expect(await code(context.service.preview(employee, id))).toBe('forbidden')
  })
})

describe('the onboarding contents of a person', () => {
  it('lists every content with its state, the opening day and the day it was seen', async () => {
    const context = setup()
    const { id } = await published(context, [video(), material({ day: 5 })])
    const lessons = (await context.service.onboardingOf([ids.bruno])).get(ids.bruno)
    expect(lessons).toMatchObject([
      { trackId: id, title: 'Boas-vindas', state: 'now', completedOn: null },
      { trackId: id, title: 'Guia da primeira semana', state: 'locked', opensOn: '2026-12-26' },
    ])
    await context.repository.addLessonCompletion({
      personId: ids.bruno,
      trackId: id,
      lessonId: lessons?.[0]?.lessonId ?? '',
      completedAt: `${today}T12:00:00.000Z`,
    })
    const after = (await context.service.onboardingOf([ids.bruno, ids.ana])).get(ids.bruno)
    expect(after?.[0]).toMatchObject({ state: 'done', completedOn: today })
  })

  it('leaves out who the track does not reach and the tracks of other types', async () => {
    const context = setup()
    await published(context, [video()])
    expect((await context.service.onboardingOf([ids.ana])).get(ids.ana)).toEqual([])
    expect((await context.service.onboardingOf([])).size).toBe(0)
  })
})

describe('a track inside another', () => {
  const linkedTrack = sampleTrack({
    id: 'safety',
    title: 'Segurança',
    audience: { kind: 'people', personIds: [ids.ana] },
    units: [
      {
        id: 'only',
        title: 'Única',
        icon: null,
        framing: 'scam',
        steps: sampleTrack().units[0]?.steps.slice(0, 1) ?? [],
      },
    ],
  })
  const link: ItemInput = { kind: 'track', trackId: 'safety', required: true, day: 1 }

  it('opens the linked track to who has the parent and finishes both together', async () => {
    const context = setup({ tracks: [linkedTrack] })
    expect((await context.service.mine(employee)).tracks).toEqual([])
    const { id, items } = await published(context, [link])
    expect(items[0]).toMatchObject({ title: 'Segurança', linkedTrackId: 'safety' })
    expect((await context.service.mine(employee)).tracks.map((track) => track.id)).toEqual(['safety', id])
    expect(await code(context.service.complete(employee, id, items[0]?.id ?? '', {}))).toBe('linked_track')
    await context.service.complete(employee, 'safety', 'one', { a: risky, b: risky })
    const parent = (await context.service.mine(employee)).tracks.find((track) => track.id === id)
    expect(parent).toMatchObject({ completed: true, done: 1, completedOn: today })
    expect(context.timeline.events).toHaveLength(2)
    const people = await context.service.people(peopleTeam, 'safety')
    expect(people.people.map((record) => record.name).sort()).toEqual(['Ana Costa', 'Bruno Reis'])
  })

  it('refuses a repeated link, itself, a draft and a second level', async () => {
    const context = setup({ tracks: [linkedTrack] })
    const { id } = await published(context, [link])
    expect(await code(context.service.addItem(peopleTeam, id, link))).toBe('linked_track')
    expect(await code(context.service.addItem(peopleTeam, id, { ...link, trackId: id }))).toBe('linked_track')
    const draft = await context.service.createDraft(peopleTeam, { ...details, title: 'Outra' })
    expect(await code(context.service.addItem(peopleTeam, id, { ...link, trackId: draft.id }))).toBe(
      'linked_track',
    )
    expect(await code(context.service.addItem(peopleTeam, draft.id, { ...link, trackId: id }))).toBe(
      'linked_track',
    )
    expect((await context.service.build(peopleTeam, draft.id)).linkable).toEqual([
      { id: 'safety', title: 'Segurança' },
    ])
  })
})

describe('build routes', () => {
  const send = (method: string, payload?: unknown) => ({
    method,
    headers: { 'content-type': 'application/json' },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })

  it('goes from the draft to the published track', async () => {
    const { service } = setup()
    const app = asViewer(createLearningRoutes(service), peopleTeam)
    const created = await app.request('/tracks/drafts', send('POST', details))
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const added = await app.request(`/tracks/${id}/build/items`, send('POST', video()))
    const { items } = (await added.json()) as { items: { id: string }[] }
    expect(added.status).toBe(201)
    const itemUrl = `/tracks/${id}/build/items/${items[0]?.id}`
    expect((await app.request(itemUrl, send('PUT', video({ minutes: 8 })))).status).toBe(200)
    expect((await app.request(`${itemUrl}/move`, send('POST', { by: 1 }))).status).toBe(200)
    expect((await app.request(`/tracks/${id}/preview`)).status).toBe(200)
    expect((await app.request(`/tracks/${id}/preview/lessons/${items[0]?.id}`)).status).toBe(200)
    expect((await app.request(`/tracks/${id}/build`, send('PUT', details))).status).toBe(200)
    expect((await app.request(`/tracks/${id}/build/publish`, send('POST'))).status).toBe(200)
    expect((await app.request(itemUrl, send('DELETE'))).status).toBe(422)
    expect((await app.request(`/tracks/drafts/${id}`, send('DELETE'))).status).toBe(422)
  })

  it('refuses an address that is not https and who is not from the people team', async () => {
    const { service } = setup()
    const { id } = await service.createDraft(peopleTeam, details)
    const app = asViewer(createLearningRoutes(service), peopleTeam)
    for (const url of ['http://example.com/a', 'javascript:alert(1)', '/inside']) {
      const response = await app.request(`/tracks/${id}/build/items`, send('POST', video({ url })))
      expect(response.status).toBe(400)
    }
    const outsider = asViewer(createLearningRoutes(service), employee)
    expect((await outsider.request(`/tracks/${id}/build`)).status).toBe(403)
    expect((await outsider.request('/tracks/drafts', send('POST', details))).status).toBe(403)
  })
})
