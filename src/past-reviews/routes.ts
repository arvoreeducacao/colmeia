import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import { pastImportSchema } from './model.js'
import { type PastReviewService, type PastScope, pastImporterRoles, pastScopes } from './service.js'

const idSchema = z.coerce.number().int().positive().max(2_147_483_647)
const scopeSchema = z.enum(pastScopes).default('all')

export function createPastReviewRoutes(
  service: PastReviewService,
  log: (message: string) => void = (message) => console.log(message),
): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()

  const one =
    <T>(key: string, load: (viewer: Viewer, id: number, scope: PastScope) => Promise<T | null>) =>
    async (c: Context<AuthEnv>) => {
      const id = idSchema.safeParse(c.req.param('id'))
      const scope = scopeSchema.safeParse(c.req.query('scope'))
      if (!scope.success) return c.json({ error: 'invalid_scope' }, 400)
      const found = id.success ? await load(c.get('viewer'), id.data, scope.data) : null
      if (!found) return c.json({ error: 'not_found' }, 404)
      c.header('cache-control', 'no-store')
      return c.json({ [key]: found })
    }

  api.get('/', async (c) => {
    const scope = scopeSchema.safeParse(c.req.query('scope'))
    if (!scope.success) return c.json({ error: 'invalid_scope' }, 400)
    c.header('cache-control', 'no-store')
    return c.json(await service.overview(c.get('viewer'), scope.data))
  })
  api.get(
    '/reviews/:id',
    one('review', (viewer, id, scope) => service.review(viewer, id, scope)),
  )
  api.get(
    '/feedbacks/:id',
    one('feedback', (viewer, id, scope) => service.feedback(viewer, id, scope)),
  )
  api.get(
    '/surveys/:id',
    one('survey', (viewer, id, scope) => service.survey(viewer, id, scope)),
  )

  api.post('/import', bodyLimit({ maxSize: 16 * 1024 * 1024 }), async (c) => {
    if (!c.get('viewer').roles.some((role) => pastImporterRoles.includes(role)))
      return c.json({ error: 'forbidden' }, 403)
    const parsed = pastImportSchema.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) return c.json({ error: 'invalid_export', issues: parsed.error.issues.length }, 400)
    const report = await service.import(parsed.data, c.req.query('write') === 'true')
    log(`past reviews import: ${JSON.stringify(report)}`)
    return c.json(report)
  })
  return api
}
