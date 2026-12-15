import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Role } from '../core/types.js'
import { buildOrgChart } from './chart.js'
import { buildOfficeMap } from './office.js'
import { layoutPlan, officePlanSchema, seatedPersonIds } from './plan.js'
import type { OfficePlanRepository } from './plan-store.js'
import type { OrgSource } from './source.js'

export type OrgApiDeps = {
  source: OrgSource
  plans: OfficePlanRepository
  today?: () => string
}

export const planEditorRoles: readonly Role[] = ['people_team', 'admin']

const utcToday = () => new Date().toISOString().slice(0, 10)

export function canEditOfficePlan(roles: readonly Role[]): boolean {
  return roles.some((role) => planEditorRoles.includes(role))
}

export function createOrgApi({ source, plans, today = utcToday }: OrgApiDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  app.get('/chart', async (c) => {
    const [people, teams, positions] = await Promise.all([
      source.listPeople(),
      source.listTeams(),
      source.listPositions(),
    ])
    return c.json(buildOrgChart({ people, teams, positions, today: today() }))
  })
  app.get('/office', async (c) => {
    const [people, teams, plan] = await Promise.all([source.listPeople(), source.listTeams(), plans.read()])
    const { floors, assignments } = layoutPlan(plan)
    return c.json(buildOfficeMap({ floors, assignments, people, teams, today: today() }))
  })
  app.get('/office/plan', async (c) => c.json(await plans.read()))
  app.put('/office/plan', async (c) => {
    const viewer = c.get('viewer')
    if (!canEditOfficePlan(viewer.roles)) return c.json({ error: 'forbidden' }, 403)
    const parsed = officePlanSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) {
      return c.json(
        {
          error: 'invalid_plan',
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
        400,
      )
    }
    const known = new Set((await source.listPeople()).map((person) => person.id))
    const unknown = seatedPersonIds(parsed.data).filter((personId) => !known.has(personId))
    if (unknown.length > 0) return c.json({ error: 'unknown_people', personIds: unknown }, 422)
    const result = await plans.save(parsed.data, viewer.personId)
    if (result.status === 'stale') return c.json({ error: 'stale_plan', revision: result.revision }, 409)
    return c.json(result.plan)
  })
  return app
}
