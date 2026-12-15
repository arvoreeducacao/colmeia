import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { buildPeopleList, loadProfile } from './profile.js'
import type { ProfileSource } from './source.js'
import { buildMyTeam } from './team.js'

export type ProfileApiDeps = {
  source: ProfileSource
  today?: () => string
}

const utcToday = () => new Date().toISOString().slice(0, 10)
const personIdSchema = z.uuid()

export function createProfileApi({ source, today = utcToday }: ProfileApiDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  app.get('/people', async (c) => {
    const [people, teams, positions] = await Promise.all([
      source.listPeople(),
      source.listTeams(),
      source.listPositions(),
    ])
    return c.json(buildPeopleList({ people, teams, positions, today: today() }))
  })
  app.get('/team', async (c) => {
    const [people, teams, positions] = await Promise.all([
      source.listPeople(),
      source.listTeams(),
      source.listPositions(),
    ])
    return c.json(
      buildMyTeam({ people, teams, positions, viewerId: c.get('viewer').personId, today: today() }),
    )
  })
  app.get('/people/:personId', async (c) => {
    const personId = personIdSchema.safeParse(c.req.param('personId'))
    if (!personId.success) return c.json({ error: 'not_found' }, 404)
    const profile = await loadProfile({
      source,
      viewer: c.get('viewer'),
      personId: personId.data,
      today: today(),
    })
    if (!profile) return c.json({ error: 'not_found' }, 404)
    return c.json(profile)
  })
  return app
}
