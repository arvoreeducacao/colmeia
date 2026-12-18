import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import { type GupyService, GupyServiceError, gupyImporterRoles, gupyReaderRoles } from './service.js'

export function createGupyRoutes(service: GupyService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.get('/', async (c) => {
    if (!c.get('viewer').roles.some((role) => gupyReaderRoles.includes(role)))
      return c.json({ error: 'forbidden' }, 403)
    return c.json(await service.summary())
  })
  api.post('/import', async (c) => {
    const viewer = c.get('viewer')
    if (!viewer.roles.some((role) => gupyImporterRoles.includes(role)))
      return c.json({ error: 'forbidden' }, 403)
    try {
      return c.json({ run: await service.start(viewer.personId) }, 202)
    } catch (error) {
      if (error instanceof GupyServiceError)
        return c.json({ error: error.code }, error.code === 'off' ? 503 : 409)
      throw error
    }
  })
  return api
}
