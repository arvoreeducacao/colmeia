import { describe, expect, it } from 'vitest'
import { lessonSchema, type Track, trackSchema, videoSchema } from './content.js'
import { createLearningModule } from './index.js'
import { InMemoryLearningRepository } from './repository.js'
import {
  asViewer,
  employee,
  ids,
  memoryPeople,
  memoryTimeline,
  peopleTeam,
  person,
  sampleTrack,
} from './testing.js'

const video = {
  file: 'conduct/video.mp4',
  captions: 'conduct/captions.vtt',
  minutes: 28,
  materials: [
    { id: 'support', title: 'Material', file: 'conduct/support.pdf' },
    { id: 'channel', title: 'Canal', url: '/public/listening' },
  ],
  confirmations: [
    { id: 'watched', text: 'Assisti até o final.' },
    { id: 'channel', text: 'Conheço o canal.' },
  ],
}

const videoTrack = (): Track =>
  trackSchema.parse({
    ...sampleTrack(),
    id: 'conduct',
    title: 'Conduta',
    required: true,
    units: [
      { id: 'training', title: 'Treinamento', steps: [{ id: 'video', title: 'Aula', kind: 'video', video }] },
    ],
  })

function setup() {
  const timeline = memoryTimeline()
  const asked: string[] = []
  const learning = createLearningModule({
    people: memoryPeople([person(ids.peopleLead, 'Lia Fontes'), person(ids.bruno, 'Bruno Tavares')]),
    timeline,
    repository: new InMemoryLearningRepository([videoTrack(), sampleTrack()]),
    files: {
      link: async (key) => {
        asked.push(key)
        return `https://files.example/${key}?signed`
      },
      read: async () => 'WEBVTT\n',
    },
    now: () => new Date('2026-12-15T15:00:00.000Z'),
  })
  const as = (viewer = employee) => asViewer(learning.routes, viewer)
  const complete = (confirmed?: string[]) =>
    as().request('/tracks/conduct/lessons/video/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answers: {}, confirmed }),
    })
  return { as, complete, timeline, asked }
}

describe('video lessons', () => {
  it('accepts a video without questions and refuses a mix', () => {
    const base = { id: 'video', title: 'Aula' }
    expect(lessonSchema.safeParse({ ...base, kind: 'video', video }).success).toBe(true)
    expect(lessonSchema.safeParse({ ...base, kind: 'video' }).success).toBe(false)
    expect(lessonSchema.safeParse({ ...base, kind: 'choice', questions: [] }).success).toBe(false)
    expect(lessonSchema.safeParse({ ...base, kind: 'choice', video }).success).toBe(false)
  })

  it.each(['javascript:alert(1)', 'http://site.example', '//site.example', '/\\site.example'])(
    'refuses %s as the address of a material',
    (url) => {
      expect(
        videoSchema.safeParse({ ...video, materials: [{ id: 'link', title: 'Link', url }] }).success,
      ).toBe(false)
    },
  )

  it.each(['../secret', '/root', 'a/../b', 'a//b'])('refuses %s as a stored file', (file) => {
    expect(videoSchema.safeParse({ ...video, file }).success).toBe(false)
  })

  it('refuses a material with the name of the video', () => {
    const materials = [{ id: 'video', title: 'Material', file: 'conduct/support.pdf' }]
    expect(videoSchema.safeParse({ ...video, materials }).success).toBe(false)
  })

  it('shows the lesson without the place of its files', async () => {
    const { as } = setup()
    const body = await (await as().request('/tracks/conduct/lessons/video')).json()
    expect(body.lesson.video).toEqual({
      minutes: 28,
      captions: true,
      url: null,
      materials: [
        { id: 'support', title: 'Material', detail: null, url: null },
        { id: 'channel', title: 'Canal', detail: null, url: '/public/listening' },
      ],
      confirmations: video.confirmations,
    })
    expect(JSON.stringify(body)).not.toContain('conduct/')
  })

  it('opens each file only by its name in the lesson', async () => {
    const { as, asked } = setup()
    const file = (name: string, lesson = 'conduct/lessons/video') =>
      as().request(`/tracks/${lesson}/files/${name}`)
    const opened = await file('video')
    expect(opened.status).toBe(302)
    expect(opened.headers.get('location')).toBe('https://files.example/conduct/video.mp4?signed')
    expect(opened.headers.get('cache-control')).toBe('private, no-store')
    expect((await file('support')).status).toBe(302)
    const captions = await file('captions')
    expect(captions.headers.get('content-type')).toContain('text/vtt')
    expect(await captions.text()).toBe('WEBVTT\n')
    expect((await file('channel')).status).toBe(404)
    expect((await file('nope')).status).toBe(404)
    expect((await file('video', 'basics/lessons/one')).status).toBe(404)
    expect((await file('video', 'basics/lessons/two')).status).toBe(409)
    expect(asked).toEqual(['conduct/video.mp4', 'conduct/support.pdf'])
  })

  it('finishes only with every confirmation', async () => {
    const { as, complete, timeline } = setup()
    expect((await complete()).status).toBe(422)
    expect(await (await complete(['watched'])).json()).toEqual({ error: 'not_confirmed' })
    expect(timeline.events).toHaveLength(0)
    const done = await (await complete(['watched', 'channel'])).json()
    expect(done).toMatchObject({ trackCompleted: true, next: null })
    expect(timeline.events.map((event) => event.type)).toEqual(['track_completed'])
    const people = await (await as(peopleTeam).request('/tracks/conduct/people')).json()
    expect(people.people[0]).toMatchObject({ stage: 'done', completedOn: '2026-12-15' })
  })
})
