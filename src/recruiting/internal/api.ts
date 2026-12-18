import { Hono } from 'hono'
import type { AuthEnv } from '../../auth/middleware.js'
import { handleError } from '../api.js'
import type { InternalMatchService } from './service.js'

export function createInternalRoutes(service: InternalMatchService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()

  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })

  api.get('/openings/:id/internal-matches', async (c) =>
    c.json(await service.list(c.get('viewer'), c.req.param('id'))),
  )

  api.post('/openings/:id/internal-matches/check', async (c) =>
    c.json(await service.recheck(c.get('viewer'), c.req.param('id'))),
  )

  api.put('/internal-matches/:id', async (c) =>
    c.json(await service.edit(c.get('viewer'), c.req.param('id'), await c.req.json().catch(() => null))),
  )

  api.post('/internal-matches/:id/invite', async (c) =>
    c.json(await service.invite(c.get('viewer'), c.req.param('id'), await c.req.json().catch(() => null))),
  )

  api.post('/internal-matches/:id/dismiss', async (c) =>
    c.json(await service.dismiss(c.get('viewer'), c.req.param('id'))),
  )

  api.post('/internal-matches/:id/restore', async (c) =>
    c.json(await service.restore(c.get('viewer'), c.req.param('id'))),
  )

  api.get('/talent-pool', async (c) => c.json(await service.talentPool(c.get('viewer'), c.req.query('q'))))

  api.post('/talent-pool/:applicationId/propose', async (c) =>
    c.json(
      await service.propose(
        c.get('viewer'),
        c.req.param('applicationId'),
        await c.req.json().catch(() => null),
      ),
      201,
    ),
  )

  return api
}
