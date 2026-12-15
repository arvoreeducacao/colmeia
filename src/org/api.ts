import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import { buildOrgChart } from './chart.js'
import { buildOfficeMap, type OfficeSource } from './office.js'
import type { OrgSource } from './source.js'

export type OrgApiDeps = {
  source: OrgSource
  office: OfficeSource
  today?: () => string
}

const utcToday = () => new Date().toISOString().slice(0, 10)

export function createOrgApi({ source, office, today = utcToday }: OrgApiDeps): Hono<AuthEnv> {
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
    const [people, teams, floors, assignments] = await Promise.all([
      source.listPeople(),
      source.listTeams(),
      office.listFloors(),
      office.listAssignments(),
    ])
    return c.json(buildOfficeMap({ floors, assignments, people, teams, today: today() }))
  })
  return app
}
