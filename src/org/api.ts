import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import { buildOrgChart } from './chart.js'
import type { OrgSource } from './source.js'

export type OrgApiDeps = {
  source: OrgSource
  today?: () => string
}

const utcToday = () => new Date().toISOString().slice(0, 10)

export function createOrgApi({ source, today = utcToday }: OrgApiDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  app.get('/chart', async (c) => {
    const [people, teams, positions] = await Promise.all([
      source.listPeople(),
      source.listTeams(),
      source.listPositions(),
    ])
    return c.json(buildOrgChart({ people, teams, positions, today: today() }))
  })
  return app
}
