import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Role } from '../core/types.js'
import { type GupyHistory, historyResults } from './history.js'
import {
  type GupyService,
  GupyServiceError,
  gupyImporterRoles,
  gupyReaderRoles,
  gupyResumeRoles,
} from './service.js'

const idSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const pageSchema = z.coerce.number().int().positive().max(10_000).catch(1)
const querySchema = z.string().trim().max(120).catch('')
const resultSchema = z.enum(historyResults).nullable().catch(null)

export const RESUME_PURPOSE = 'hiring_history'

export function createGupyRoutes(service: GupyService, history: GupyHistory): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  const allowed = (c: Context<AuthEnv>, roles: readonly Role[]) =>
    c.get('viewer').roles.some((role) => roles.includes(role))
  const refuse = (c: Context<AuthEnv>) => c.json({ error: 'forbidden' }, 403)
  const missing = (c: Context<AuthEnv>) => c.json({ error: 'not_found' }, 404)

  api.get('/', async (c) => (allowed(c, gupyReaderRoles) ? c.json(await service.summary()) : refuse(c)))

  api.get('/jobs', async (c) =>
    allowed(c, gupyReaderRoles) ? c.json({ jobs: await history.jobs() }) : refuse(c),
  )

  api.get('/jobs/:id', async (c) => {
    if (!allowed(c, gupyReaderRoles)) return refuse(c)
    const id = idSchema.safeParse(c.req.param('id'))
    const job = id.success ? await history.job(id.data) : null
    return job ? c.json({ job }) : missing(c)
  })

  api.get('/jobs/:id/people', async (c) => {
    if (!allowed(c, gupyReaderRoles)) return refuse(c)
    const id = idSchema.safeParse(c.req.param('id'))
    if (!id.success) return missing(c)
    return c.json(
      await history.jobPeople(id.data, {
        query: querySchema.parse(c.req.query('q')),
        result: resultSchema.parse(c.req.query('result') ?? null),
        page: pageSchema.parse(c.req.query('page')),
      }),
    )
  })

  api.get('/people', async (c) =>
    allowed(c, gupyReaderRoles)
      ? c.json(
          await history.people(querySchema.parse(c.req.query('q')), pageSchema.parse(c.req.query('page'))),
        )
      : refuse(c),
  )

  api.get('/applications/:id/file', async (c) => {
    if (!allowed(c, gupyResumeRoles)) return refuse(c)
    const id = idSchema.safeParse(c.req.param('id'))
    const file = id.success
      ? await history.file({ personId: c.get('viewer').personId, purpose: RESUME_PURPOSE }, id.data)
      : null
    if (!file) return missing(c)
    c.header('cache-control', 'no-store')
    return c.json({ file })
  })

  api.post('/import', async (c) => {
    if (!allowed(c, gupyImporterRoles)) return refuse(c)
    try {
      return c.json({ run: await service.start(c.get('viewer').personId) }, 202)
    } catch (error) {
      if (error instanceof GupyServiceError)
        return c.json({ error: error.code }, error.code === 'off' ? 503 : 409)
      throw error
    }
  })
  return api
}
