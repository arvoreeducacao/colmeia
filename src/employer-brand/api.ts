import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { EmployerBrandError, type EmployerBrandService } from './service.js'

const errorStatus: Record<EmployerBrandError['code'], ContentfulStatusCode> = {
  forbidden: 403,
  not_found: 404,
  search_off: 409,
  search_running: 409,
}

const idSchema = z.uuid()
const readSchema = z.object({ read: z.boolean() })
const dismissSchema = z.object({ dismissed: z.boolean() })

export function createEmployerBrandApi(service: EmployerBrandService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    if (error instanceof EmployerBrandError) return c.json({ error: error.code }, errorStatus[error.code])
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  api.get('/', async (c) => c.json(await service.current(c.get('viewer'))))
  api.put('/terms', async (c) => c.json(await service.saveTerms(c.get('viewer'), await c.req.json())))
  api.post('/search', async (c) => c.json((await service.requestSearch(c.get('viewer'))).brand, 202))
  api.post('/reviews/:id/read', async (c) => {
    const { read } = readSchema.parse(await c.req.json())
    return c.json(await service.setRead(c.get('viewer'), idSchema.parse(c.req.param('id')), read))
  })
  api.post('/mentions/:id/dismiss', async (c) => {
    const { dismissed } = dismissSchema.parse(await c.req.json())
    return c.json(
      await service.setMentionDismissed(c.get('viewer'), idSchema.parse(c.req.param('id')), dismissed),
    )
  })
  api.post('/themes/:id/dismiss', async (c) => {
    const { dismissed } = dismissSchema.parse(await c.req.json())
    return c.json(
      await service.setThemeDismissed(c.get('viewer'), idSchema.parse(c.req.param('id')), dismissed),
    )
  })
  return api
}
