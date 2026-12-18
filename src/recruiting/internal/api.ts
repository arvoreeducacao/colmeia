import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { handleError } from '../api.js'
import type { InsiderService } from './applicant.js'
import type { InternalMatchService } from './service.js'

const markSchema = z.object({ personId: z.uuid() })

export function createInternalRoutes(
  service: InternalMatchService,
  insiders?: InsiderService,
): Hono<AuthEnv> {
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

  if (insiders) {
    api.get('/applications/:applicationId/insider', async (c) =>
      c.json({ insider: await insiders.view(c.get('viewer'), c.req.param('applicationId')) }),
    )
    api.post('/applications/:applicationId/insider', async (c) => {
      const { personId } = markSchema.parse(await c.req.json().catch(() => null))
      return c.json({ insider: await insiders.mark(c.get('viewer'), c.req.param('applicationId'), personId) })
    })
  }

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
