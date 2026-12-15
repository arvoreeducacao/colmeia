import { describe, expect, it } from 'vitest'
import { createAccessModule } from './index.js'
import {
  asViewer,
  changes,
  employee,
  ids,
  memoryPeople,
  memoryTimeline,
  peopleTeam,
  person,
} from './testing.js'

function setup() {
  const people = memoryPeople([
    person(ids.peopleLead, 'Lia Fontes'),
    person(ids.bruno, 'Bruno Tavares', { positionId: ids.sdr }),
  ])
  const timeline = memoryTimeline()
  const access = createAccessModule({
    people,
    timeline,
    now: () => new Date('2026-12-15T15:00:00.000Z'),
    log: () => {},
  })
  const as = (viewer = peopleTeam) => asViewer(access.routes, viewer)
  const json = (method: string, body?: unknown) => ({
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { people, timeline, access, as, json }
}

describe('access routes', () => {
  it('sets up the directory and packages, then shows and completes the tasks', async () => {
    const { as, json, timeline } = setup()
    expect((await as().request('/systems/crm', json('PUT', { name: 'CRM', icon: 'handshake' }))).status).toBe(
      200,
    )
    expect((await as().request('/systems/google', json('PUT', { name: 'Google' }))).status).toBe(200)
    const saved = await as().request(
      `/packages/${ids.sdr}`,
      json('PUT', { items: [{ systemId: 'crm', scope: 'carteira própria' }, { systemId: 'google' }] }),
    )
    expect(saved.status).toBe(200)
    const board = (await (await as().request('/board')).json()) as {
      people: { id: string; cells: Record<string, string>; tasks: Record<string, string> }[]
    }
    const bruno = board.people.find((row) => row.id === ids.bruno)
    expect(bruno?.cells).toEqual({ crm: 'add', google: 'add' })
    const done = await as().request(`/tasks/${bruno?.tasks.crm}/done`, json('POST'))
    expect(done.status).toBe(200)
    expect((await as().request(`/tasks/${bruno?.tasks.crm}/done`, json('POST'))).status).toBe(409)
    expect((await as().request(`/tasks/${bruno?.tasks.google}/dismiss`, json('POST'))).status).toBe(200)
    expect(timeline.events.map((event) => event.type)).toEqual(['access_granted'])
  })

  it('asks for a task and removes leftovers in one call', async () => {
    const { as, json, access } = setup()
    await access.service.saveSystem(peopleTeam, { id: 'slack', name: 'Slack', icon: null })
    const asked = await as().request(
      '/tasks',
      json('POST', { personId: ids.bruno, systemId: 'slack', action: 'grant' }),
    )
    expect(asked.status).toBe(201)
    const task = (await asked.json()) as { id: string }
    await as().request(`/tasks/${task.id}/done`, json('POST'))
    const revoke = await as().request(
      '/tasks',
      json('POST', { personId: ids.bruno, systemId: 'slack', action: 'revoke' }),
    )
    expect(revoke.status).toBe(201)
    const leftovers = await as().request('/tasks/leftovers/done', json('POST', {}))
    expect(await leftovers.json()).toEqual({ done: 0 })
  })

  it('answers with the right status codes', async () => {
    const { as, json } = setup()
    expect((await as(employee).request('/board')).status).toBe(403)
    expect((await asViewerless().request('/board')).status).toBe(401)
    expect((await as().request('/tasks/missing/done', json('POST'))).status).toBe(404)
    expect((await as().request('/tasks', json('POST', { personId: 'x' }))).status).toBe(400)
    expect((await as().request('/systems/BAD ID', json('PUT', { name: '' }))).status).toBe(400)
    expect((await as().request('/packages/not-a-uuid', json('PUT', { items: [] }))).status).toBe(400)
    expect(
      (
        await as().request(
          `/packages/${ids.sdr}`,
          json('PUT', { items: [{ systemId: 'missing', scope: null }] }),
        )
      ).status,
    ).toBe(422)
  })

  function asViewerless() {
    return asViewer(setup().access.routes, undefined)
  }
})

describe('access module', () => {
  it('reconciles people when core says they joined, changed or left', async () => {
    const { access, people } = setup()
    await access.service.saveSystem(peopleTeam, { id: 'crm', name: 'CRM', icon: null })
    await access.service.savePackage(peopleTeam, ids.sdr, [{ systemId: 'crm', scope: null }])
    const bus = changes()
    access.listen(bus)
    const rafael = person(ids.rafael, 'Rafael Couto', { positionId: ids.sdr, status: 'onboarding' })
    people.people.push(rafael)
    bus.emit('person.created', rafael)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const board = await access.service.board(peopleTeam)
    expect(board.people.find((row) => row.id === ids.rafael)?.cells).toEqual({ crm: 'add' })
    expect(await access.reconcileAll()).toBe(0)
  })
})
