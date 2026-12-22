import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { InMemoryAccessRepository } from '../access/repository.js'
import { AccessService } from '../access/service.js'
import { memoryPeople, memoryTimeline } from '../access/testing.js'
import type { AuthEnv } from '../auth/middleware.js'
import { createOrgApi } from '../org/api.js'
import { exampleOrg, examplePeopleIds } from '../org/fixtures.js'
import { exampleOfficePlan } from '../org/office-fixtures.js'
import { inMemoryOfficePlans } from '../org/plan-store.js'
import { inMemoryOrgSource } from '../org/source.js'
import { createProfileApi } from '../profile/api.js'
import { exampleProfileData } from '../profile/fixtures.js'
import { inMemoryProfileSource } from '../profile/source.js'
import type { Role, Viewer } from './types.js'

const id = (key: string) => examplePeopleIds[key] as string
const onLeave = id('hugo')
const today = () => '2026-12-15'

const viewer = (key: string, ...roles: Role[]): Viewer => ({
  personId: id(key),
  roles: ['employee', ...roles],
})

function appFor(as: Viewer) {
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', as)
    await next()
  })
  app.route('/', createProfileApi({ source: inMemoryProfileSource(exampleProfileData), today }))
  app.route(
    '/org',
    createOrgApi({
      source: inMemoryOrgSource(exampleOrg),
      plans: inMemoryOfficePlans(exampleOfficePlan),
      today,
    }),
  )
  return app
}

const paths = ['/people', `/people/${onLeave}`, '/org/chart', '/org/office', '/team']

async function bodies(as: Viewer) {
  const app = appFor(as)
  return Promise.all(
    paths.map(async (path) => {
      const response = await app.request(path)
      expect(response.status).toBe(200)
      return response.text()
    }),
  )
}

const allowed: [string, Viewer][] = [
  ['the person', viewer('hugo')],
  ['the direct leader', viewer('cecilia')],
  ['the leader above', viewer('teresa')],
  ['the people team', viewer('marta', 'people_team')],
  ['payroll', viewer('joana', 'payroll')],
]

const others: [string, Viewer][] = [
  ['a colleague in the same team', viewer('natalia')],
  ['a leader of another team', viewer('igor')],
  ['an administrator', viewer('diego', 'admin')],
  ['a listening recipient', viewer('diego', 'listening_recipient')],
]

describe('who sees that a person is on leave', () => {
  it.each(allowed)('%s sees it in the list, on the page and in the org chart', async (_, as) => {
    const [list, page, chart] = (await bodies(as)).map((body) => JSON.parse(body))
    expect(list.counts).toMatchObject({ active: 27, on_leave: 1 })
    expect(list.rows.find((row: { id: string }) => row.id === onLeave)).toMatchObject({
      status: 'on_leave',
      group: 'on_leave',
    })
    expect(page.person.status).toBe('on_leave')
    expect(chart.people.find((person: { id: string }) => person.id === onLeave).status).toBe('on_leave')
  })

  it.each(others)('%s gets the person like anyone else', async (_, as) => {
    const answers = await bodies(as)
    const [list, page, chart] = answers.map((body) => JSON.parse(body))
    expect(list.counts).toMatchObject({ active: 28, on_leave: 0 })
    expect(list.rows.find((row: { id: string }) => row.id === onLeave)).toMatchObject({
      status: 'active',
      group: 'active',
    })
    expect(page.person.status).toBe('active')
    expect(chart.people.find((person: { id: string }) => person.id === onLeave).status).toBe('active')
    for (const answer of answers) {
      expect(answer.replaceAll('"on_leave":0', '')).not.toContain('on_leave')
      expect(answer).not.toContain('leave_started')
    }
  })

  it('keeps it out of the access board of an administrator who is not in the people team', async () => {
    const service = new AccessService({
      repository: new InMemoryAccessRepository(),
      people: memoryPeople([...exampleOrg.people]),
      timeline: memoryTimeline(),
    })
    const statusFor = async (as: Viewer) =>
      (await service.board(as)).people.find((row) => row.id === onLeave)?.status
    expect(await statusFor(viewer('diego', 'admin'))).toBe('active')
    expect(await statusFor(viewer('marta', 'people_team'))).toBe('on_leave')
  })
})
