import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import type { Role, Viewer } from '../core/types.js'
import { createOrgApi } from './api.js'
import { orgChartSchema } from './chart.js'
import { exampleOrg, examplePeopleIds } from './fixtures.js'
import { officeMapSchema } from './office.js'
import { exampleDeskId, exampleOfficePlan } from './office-fixtures.js'
import { type OfficePlan, officePlanSchema } from './plan.js'
import { inMemoryOfficePlans } from './plan-store.js'
import { inMemoryOrgSource } from './source.js'

const id = (key: string) => examplePeopleIds[key] as string
const outsider = '00000000-0000-4000-8000-999999999999'

function apiAs(viewer: Viewer) {
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', viewer)
    await next()
  })
  app.route(
    '/',
    createOrgApi({
      source: inMemoryOrgSource(exampleOrg),
      plans: inMemoryOfficePlans(exampleOfficePlan),
      today: () => '2026-12-15',
    }),
  )
  return app
}

const people = () => apiAs({ personId: id('marta'), roles: ['employee', 'people_team'] })
const employee = () => apiAs({ personId: id('diego'), roles: ['employee'] })

const put = (api: Hono<AuthEnv>, body: unknown) =>
  api.request('/office/plan', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

function withSeat(plan: OfficePlan, deskId: string, personId: string | null): OfficePlan {
  return {
    ...plan,
    floors: plan.floors.map((floor) => ({
      ...floor,
      islands: floor.islands.map((island) => ({
        ...island,
        desks: island.desks.map((desk) => (desk.id === deskId ? { ...desk, personId } : desk)),
      })),
    })),
  }
}

describe('org api', () => {
  it('answers the org chart built from the source', async () => {
    const response = await employee().request('/chart')
    expect(response.status).toBe(200)
    const chart = orgChartSchema.parse(await response.json())
    expect(chart.top?.name).toBe('Teresa Vasconcelos')
    expect(chart.arriving).toBe(2)
  })

  it('answers the office map laid out from the stored plan', async () => {
    const response = await employee().request('/office')
    expect(response.status).toBe(200)
    const map = officeMapSchema.parse(await response.json())
    expect(map.floors.map((floor) => floor.name)).toEqual(['3º andar', '4º andar'])
    expect(map.seated).toBe(28)
  })

  it('answers the editable plan to anyone signed in', async () => {
    const response = await employee().request('/office/plan')
    expect(response.status).toBe(200)
    expect(officePlanSchema.parse(await response.json())).toEqual(exampleOfficePlan)
  })

  it('saves the plan for the people team and moves the revision on', async () => {
    const api = people()
    const moved = withSeat(
      withSeat(exampleOfficePlan, exampleDeskId(4, 25), null),
      exampleDeskId(4, 27),
      id('marta'),
    )
    const response = await put(api, moved)
    expect(response.status).toBe(200)
    const saved = officePlanSchema.parse(await response.json())
    expect(saved.revision).toBe(exampleOfficePlan.revision + 1)
    const map = officeMapSchema.parse(await (await api.request('/office')).json())
    const desk = map.floors.flatMap((floor) => floor.islands.flatMap((island) => island.desks))
    expect(desk.find((item) => item.person?.id === id('marta'))?.id).toBe(exampleDeskId(4, 27))
  })

  it.each([[['employee']], [['employee', 'payroll']], [['employee', 'listening_recipient']]] as Role[][][])(
    'refuses to save the whole plan for %j',
    async (roles) => {
      expect((await put(apiAs({ personId: id('diego'), roles }), exampleOfficePlan)).status).toBe(403)
    },
  )

  it('saves the whole plan for an admin', async () => {
    const admin = apiAs({ personId: id('teresa'), roles: ['employee', 'admin'] })
    expect((await put(admin, exampleOfficePlan)).status).toBe(200)
  })

  it('refuses a plan saved over an older revision', async () => {
    const api = people()
    expect((await put(api, exampleOfficePlan)).status).toBe(200)
    const response = await put(api, exampleOfficePlan)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'stale_plan', revision: exampleOfficePlan.revision + 1 })
  })

  it('refuses a person who is not in the company base', async () => {
    const response = await put(people(), withSeat(exampleOfficePlan, exampleDeskId(4, 27), outsider))
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ error: 'unknown_people', personIds: [outsider] })
  })

  it('refuses a plan that seats one person at two desks', async () => {
    const response = await put(people(), withSeat(exampleOfficePlan, exampleDeskId(4, 27), id('marta')))
    expect(response.status).toBe(400)
    const body = (await response.json()) as { error: string; issues: { message: string }[] }
    expect(body.error).toBe('invalid_plan')
    expect(body.issues.map((issue) => issue.message)).toEqual(['person_at_two_desks'])
  })

  it('refuses a body that is not a plan', async () => {
    const response = await people().request('/office/plan', { method: 'PUT', body: 'not json' })
    expect(response.status).toBe(400)
  })
})
