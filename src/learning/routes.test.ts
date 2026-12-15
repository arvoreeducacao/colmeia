import { describe, expect, it } from 'vitest'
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
  risky,
  sampleTrack,
} from './testing.js'

function setup(withStarter = false) {
  const people = memoryPeople([person(ids.peopleLead, 'Lia Fontes'), person(ids.bruno, 'Bruno Tavares')])
  const timeline = memoryTimeline()
  const learning = createLearningModule({
    people,
    timeline,
    repository: withStarter ? undefined : new InMemoryLearningRepository([sampleTrack()]),
    now: () => new Date('2026-12-15T15:00:00.000Z'),
  })
  const as = (viewer = employee) => asViewer(learning.routes, viewer)
  const json = (method: string, body?: unknown) => ({
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { as, json, timeline }
}

describe('learning routes', () => {
  it('takes a person through a lesson', async () => {
    const { as, json } = setup()
    const mine = await (await as().request('/me')).json()
    expect(mine.current).toEqual({ trackId: 'basics', unitId: 'first', lessonId: 'one' })
    const lesson = await as().request('/tracks/basics/lessons/one')
    expect(lesson.status).toBe(200)
    expect((await lesson.json()).lesson.questions).toHaveLength(2)
    expect((await as().request('/tracks/basics/lessons/two')).status).toBe(409)
    expect((await as().request('/tracks/basics/lessons/nope')).status).toBe(404)
    const check = await as().request(
      '/tracks/basics/lessons/one/check',
      json('POST', { questionId: 'a', answer: { verdict: 'safe' } }),
    )
    expect(await check.json()).toMatchObject({ correct: false, question: { answer: 'risky' } })
    expect(
      (
        await as().request(
          '/tracks/basics/lessons/one/check',
          json('POST', { questionId: 'a', answer: { verdict: 'maybe' } }),
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await as().request(
          '/tracks/basics/lessons/one/check',
          json('POST', { questionId: 'x', answer: { verdict: 'risky' } }),
        )
      ).status,
    ).toBe(422)
    expect(
      (
        await as().request(
          '/tracks/basics/lessons/one/complete',
          json('POST', { answers: { a: { verdict: 'risky' } } }),
        )
      ).status,
    ).toBe(422)
    expect((await as().request('/tracks/basics/lessons/one/complete', json('POST', {}))).status).toBe(400)
    const done = await as().request(
      '/tracks/basics/lessons/one/complete',
      json('POST', { answers: { a: { verdict: 'risky' }, b: { verdict: 'risky' } } }),
    )
    expect(done.status).toBe(200)
    expect((await done.json()).next).toEqual({ trackId: 'basics', unitId: 'first', lessonId: 'two' })
  })

  it('lets only the people team read and save the content', async () => {
    const { as, json } = setup()
    expect((await as().request('/tracks')).status).toBe(403)
    expect((await as().request('/tracks/basics')).status).toBe(403)
    const overview = await as(peopleTeam).request('/tracks')
    expect((await overview.json())[0]).toMatchObject({ id: 'basics', people: 2, progress: 0 })
    const { id: _id, ...content } = sampleTrack()
    const saved = await as(peopleTeam).request('/tracks/fresh', json('PUT', { ...content, title: 'Nova' }))
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ id: 'fresh', title: 'Nova' })
    expect((await as(peopleTeam).request('/tracks/fresh')).status).toBe(200)
    const broken = await as(peopleTeam).request('/tracks/fresh', json('PUT', { ...content, units: [] }))
    expect(broken.status).toBe(400)
    expect((await as(peopleTeam).request('/tracks/Bad%20Id', json('PUT', content))).status).toBe(400)
    expect((await as().request('/tracks/fresh', json('PUT', content))).status).toBe(403)
  })

  it('starts with the security track for everyone', async () => {
    const { as } = setup(true)
    const mine = await (await as().request('/me')).json()
    expect(mine.tracks.map((track: { id: string }) => track.id)).toEqual(['security'])
    expect(mine.waiting).toBe(1)
    expect(mine.current).toEqual({ trackId: 'security', unitId: 'email', lessonId: 'email-sender' })
  })

  it('shows the proof of training and the certificate', async () => {
    const { as, json } = setup()
    expect((await as().request('/tracks/basics/people')).status).toBe(403)
    const list = await (await as(peopleTeam).request('/tracks/basics/people')).json()
    expect(list.people.map((item: { stage: string }) => item.stage)).toEqual(['not_started', 'not_started'])
    expect((await as().request('/me/tracks/basics/certificate')).status).toBe(409)
    for (const lessonId of ['one', 'two', 'three']) {
      const answers = lessonId === 'one' ? { a: risky, b: risky } : { a: risky }
      await as().request(`/tracks/basics/lessons/${lessonId}/complete`, json('POST', { answers }))
    }
    const mine = await as().request('/me/tracks/basics/certificate')
    expect(mine.status).toBe(200)
    expect(await mine.json()).toMatchObject({ completedOn: '2026-12-15', organization: 'Sua Empresa' })
    expect((await as(peopleTeam).request(`/tracks/basics/people/${ids.bruno}/certificate`)).status).toBe(200)
    expect((await as().request(`/tracks/basics/people/${ids.peopleLead}/certificate`)).status).toBe(403)
    expect((await as(peopleTeam).request('/tracks/missing/people')).status).toBe(404)
  })
})

describe('security agent routes', () => {
  it('answers a question under /agent/answer and refuses an empty one', async () => {
    const { as, json } = setup()
    const response = await as().request('/agent/answer', json('POST', { text: 'Pague o boleto hoje' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ verdict: 'suspicious', reply: null })
    expect((await as().request('/agent/answer', json('POST', { text: '  ' }))).status).toBe(400)
  })

  it('answers 429 when the person asks too fast', async () => {
    const { as, json } = setup()
    for (let i = 0; i < 20; i += 1) await as().request('/agent/answer', json('POST', { text: 'oi' }))
    expect((await as().request('/agent/answer', json('POST', { text: 'oi' }))).status).toBe(429)
  })
})
