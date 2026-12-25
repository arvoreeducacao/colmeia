import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import { type Role, roles } from '../core/types.js'
import { createOrgApi } from './api.js'
import { exampleOrg, examplePeopleIds } from './fixtures.js'
import { myDeskAnswerSchema, myDeskRefusalSchema } from './my-desk.js'
import { deskOf, type OfficeMap } from './office.js'
import { exampleDeskId, exampleOfficePlan } from './office-fixtures.js'
import { inMemoryOfficePlans, type OfficePlanRepository } from './plan-store.js'
import { inMemoryOrgSource } from './source.js'

const id = (key: string) => examplePeopleIds[key] as string

function setup() {
  const plans = inMemoryOfficePlans(exampleOfficePlan)
  const as = (key: string, viewerRoles: Role[] = ['employee']) => {
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', { personId: id(key), roles: viewerRoles })
      await next()
    })
    app.route('/', createOrgApi({ source: inMemoryOrgSource(exampleOrg), plans, today: () => '2026-12-15' }))
    return app
  }
  return { plans, as }
}

const choose = (api: Hono<AuthEnv>, body: unknown) =>
  api.request('/office/my-desk', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const take = (api: Hono<AuthEnv>, deskId: string | null) => choose(api, { deskId })

async function seatOf(plans: OfficePlanRepository, personId: string): Promise<string | null> {
  const plan = await plans.read()
  const desk = plan.floors
    .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
    .find((item) => item.personId === personId)
  return desk?.id ?? null
}

async function occupantOf(plans: OfficePlanRepository, deskId: string): Promise<string | null> {
  const plan = await plans.read()
  const desk = plan.floors
    .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
    .find((item) => item.id === deskId)
  return desk?.personId ?? null
}

function mapDesk(office: OfficeMap, deskId: string) {
  return office.floors
    .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
    .find((desk) => desk.id === deskId)
}

describe('my desk', () => {
  it.each(roles.map((role) => [role]))('lets a person with the %s role move to a free desk', async (role) => {
    const { plans, as } = setup()
    const response = await take(
      as('diego', role === 'employee' ? ['employee'] : ['employee', role]),
      exampleDeskId(4, 7),
    )
    expect(response.status).toBe(200)
    const answer = myDeskAnswerSchema.parse(await response.json())
    expect(answer.deskId).toBe(exampleDeskId(4, 7))
    expect(deskOf(answer.office, id('diego'))?.id).toBe(exampleDeskId(4, 7))
    expect(mapDesk(answer.office, exampleDeskId(4, 1))?.person).toBeNull()
    expect(await seatOf(plans, id('diego'))).toBe(exampleDeskId(4, 7))
    expect(await occupantOf(plans, exampleDeskId(4, 1))).toBeNull()
  })

  it('keeps one desk per person and moves the plan revision on', async () => {
    const { plans, as } = setup()
    const api = as('diego')
    expect((await take(api, exampleDeskId(4, 7))).status).toBe(200)
    expect((await take(api, exampleDeskId(3, 5))).status).toBe(200)
    const plan = await plans.read()
    const mine = plan.floors
      .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
      .filter((desk) => desk.personId === id('diego'))
    expect(mine.map((desk) => desk.id)).toEqual([exampleDeskId(3, 5)])
    expect(plan.revision).toBe(exampleOfficePlan.revision + 2)
  })

  it('lets a person leave their desk', async () => {
    const { plans, as } = setup()
    const response = await take(as('diego'), null)
    expect(response.status).toBe(200)
    const answer = myDeskAnswerSchema.parse(await response.json())
    expect(answer.deskId).toBeNull()
    expect(deskOf(answer.office, id('diego'))).toBeUndefined()
    expect(await occupantOf(plans, exampleDeskId(4, 1))).toBeNull()
  })

  it('answers without a change when the person already sits there or has no desk to leave', async () => {
    const { plans, as } = setup()
    const api = as('diego')
    expect((await take(api, exampleDeskId(4, 1))).status).toBe(200)
    expect((await plans.read()).revision).toBe(exampleOfficePlan.revision)
    expect((await take(api, null)).status).toBe(200)
    expect((await take(api, null)).status).toBe(200)
    expect((await plans.read()).revision).toBe(exampleOfficePlan.revision + 1)
  })

  it('refuses a desk someone else sits at and answers the fresh map', async () => {
    const { plans, as } = setup()
    const response = await take(as('diego'), exampleDeskId(4, 25))
    expect(response.status).toBe(409)
    const refusal = myDeskRefusalSchema.parse(await response.json())
    expect(refusal.error).toBe('desk_taken')
    expect(deskOf(refusal.office, id('marta'))?.id).toBe(exampleDeskId(4, 25))
    expect(await occupantOf(plans, exampleDeskId(4, 25))).toBe(id('marta'))
    expect(await seatOf(plans, id('diego'))).toBe(exampleDeskId(4, 1))
  })

  it('refuses a desk the people team reserved with a note', async () => {
    const { plans, as } = setup()
    const response = await take(as('diego'), exampleDeskId(4, 30))
    expect(response.status).toBe(409)
    expect(myDeskRefusalSchema.parse(await response.json()).error).toBe('desk_reserved')
    expect(await occupantOf(plans, exampleDeskId(4, 30))).toBeNull()
    expect(await seatOf(plans, id('diego'))).toBe(exampleDeskId(4, 1))
  })

  it('refuses a desk kept for a person who has not started yet', async () => {
    const { plans, as } = setup()
    const response = await take(as('diego'), exampleDeskId(4, 18))
    expect(response.status).toBe(409)
    const refusal = myDeskRefusalSchema.parse(await response.json())
    expect(refusal.error).toBe('desk_reserved')
    expect(mapDesk(refusal.office, exampleDeskId(4, 18))).toMatchObject({ person: null, arriving: true })
    expect(await occupantOf(plans, exampleDeskId(4, 18))).toBe(id('elisa'))
  })

  it('gives a person the desk still held by someone who left the company', async () => {
    const { plans, as } = setup()
    const response = await take(as('diego'), exampleDeskId(4, 34))
    expect(response.status).toBe(200)
    expect(await occupantOf(plans, exampleDeskId(4, 34))).toBe(id('diego'))
    expect(await seatOf(plans, id('fabio'))).toBeNull()
  })

  it('answers 404 for a desk that is not in the plan', async () => {
    const { as } = setup()
    const response = await take(as('diego'), '00000000-0000-4000-8000-999999999999')
    expect(response.status).toBe(404)
    expect(myDeskRefusalSchema.parse(await response.json()).error).toBe('unknown_desk')
  })

  it('never moves anyone else, whatever the body says', async () => {
    const { plans, as } = setup()
    const before = await plans.read()
    for (const viewerRoles of [
      ['employee'],
      ['employee', 'people_team'],
      ['employee', 'admin'],
    ] as Role[][]) {
      const response = await choose(as('diego', viewerRoles), {
        deskId: exampleDeskId(4, 7),
        personId: id('marta'),
      })
      expect(response.status).toBe(400)
      expect(((await response.json()) as { error: string }).error).toBe('invalid_request')
    }
    expect(await plans.read()).toEqual(before)
  })

  it('refuses a body without a desk id', async () => {
    const { as } = setup()
    expect((await choose(as('diego'), {})).status).toBe(400)
    expect((await choose(as('diego'), { deskId: 'mesa 7' })).status).toBe(400)
    const broken = await as('diego').request('/office/my-desk', { method: 'PUT', body: 'not json' })
    expect(broken.status).toBe(400)
  })

  it('waits for the first day of a person who has not started', async () => {
    const { plans, as } = setup()
    const response = await take(as('murilo'), exampleDeskId(4, 7))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'not_present' })
    expect(await occupantOf(plans, exampleDeskId(4, 7))).toBeNull()
  })

  it('lets only one of two people who pick the same desk at once win', async () => {
    const { plans, as } = setup()
    const responses = await Promise.all([
      take(as('diego'), exampleDeskId(4, 7)),
      take(as('nina'), exampleDeskId(4, 7)),
    ])
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
    const loser = responses.find((response) => response.status === 409)
    expect(myDeskRefusalSchema.parse(await loser?.json()).error).toBe('desk_taken')
    const winner = await occupantOf(plans, exampleDeskId(4, 7))
    expect([id('diego'), id('nina')]).toContain(winner)
    const other = winner === id('diego') ? id('nina') : id('diego')
    expect(await seatOf(plans, other)).toBe(other === id('diego') ? exampleDeskId(4, 1) : exampleDeskId(4, 2))
  })

  it('makes the people team editor reload after a person moves', async () => {
    const { as } = setup()
    expect((await take(as('diego'), exampleDeskId(4, 7))).status).toBe(200)
    const response = await as('marta', ['employee', 'people_team']).request('/office/plan', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(exampleOfficePlan),
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'stale_plan', revision: exampleOfficePlan.revision + 1 })
  })
})
