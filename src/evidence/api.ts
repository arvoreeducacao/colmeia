import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { EvidenceSourcesError, type EvidenceSourcesService } from './service.js'

export function createEvidenceSourcesApi(service: EvidenceSourcesService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 4 * 1024 }))
  api.onError((error, c) => {
    if (error instanceof EvidenceSourcesError) return c.json({ error: error.code }, 403)
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  api.get('/', async (c) => c.json(await service.view(c.get('viewer'))))
  api.put('/company', async (c) => c.json(await service.setCompany(c.get('viewer'), await c.req.json())))
  api.put('/team', async (c) => c.json(await service.setTeam(c.get('viewer'), await c.req.json())))
  return api
}
