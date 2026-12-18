import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { ListeningChannel } from './channel.js'
import { ListeningError, type ListeningErrorCode } from './errors.js'
import type { ListeningKeys } from './keys.js'
import type { ListeningService } from './service.js'

const errorStatus: Record<ListeningErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
  no_recipients: 409,
  sealed_required: 400,
  holders_changed: 409,
  no_key: 409,
}

function handleError(error: unknown): { status: ContentfulStatusCode; body: { error: string } } {
  if (error instanceof ListeningError) return { status: errorStatus[error.code], body: { error: error.code } }
  if (error instanceof z.ZodError) return { status: 400, body: { error: 'invalid_input' } }
  throw error
}

const idSchema = z.uuid()

export function createListeningApi(
  service: ListeningService,
  keys: ListeningKeys,
  channel: ListeningChannel,
): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 256 * 1024 }))
  api.onError((error, c) => {
    const { status, body } = handleError(error)
    return c.json(body, status)
  })
  const id = (value: string | undefined) => idSchema.parse(value)

  api.get('/reports', async (c) => c.json(await service.list(c.get('viewer'))))
  api.get('/reports/:id', async (c) => c.json(await service.detail(c.get('viewer'), id(c.req.param('id')))))
  api.get('/people', async (c) => c.json(await service.people(c.get('viewer'))))
  api.put('/reports/:id/people/:personId', async (c) =>
    c.json(await service.addInvolved(c.get('viewer'), id(c.req.param('id')), id(c.req.param('personId')))),
  )
  api.delete('/reports/:id/people/:personId', async (c) =>
    c.json(await service.removeInvolved(c.get('viewer'), id(c.req.param('id')), id(c.req.param('personId')))),
  )
  api.post('/reports/:id/context', async (c) =>
    c.json(await service.searchContext(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/reports/:id/messages', async (c) =>
    c.json(await service.reply(c.get('viewer'), id(c.req.param('id')), await c.req.json()), 201),
  )
  api.post('/reports/:id/status', async (c) =>
    c.json(await service.setStatus(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.get('/recipients', async (c) => c.json(await service.recipients(c.get('viewer'))))
  api.put('/recipients/:personId', async (c) =>
    c.json(await service.addRecipient(c.get('viewer'), id(c.req.param('personId')))),
  )
  api.delete('/recipients/:personId', async (c) =>
    c.json(await service.removeRecipient(c.get('viewer'), id(c.req.param('personId')))),
  )

  api.get('/keys/me', async (c) => c.json(await keys.status(c.get('viewer'))))
  api.put('/keys/me', async (c) => c.json(await keys.register(c.get('viewer'), await c.req.json())))
  api.post('/keys/me/wraps', async (c) =>
    c.json(await keys.addWrap(c.get('viewer'), await c.req.json()), 201),
  )
  api.delete('/keys/me/wraps/:wrapId', async (c) =>
    c.json(await keys.removeWrap(c.get('viewer'), id(c.req.param('wrapId')))),
  )
  api.get('/channel-key', async (c) => c.json(await channel.status(c.get('viewer'))))
  api.put('/channel-key', async (c) =>
    c.json(await channel.register(c.get('viewer'), await c.req.json()), 201),
  )
  api.get('/grants/pending', async (c) => c.json(await keys.pendingGrants(c.get('viewer'))))
  api.post('/grants', async (c) => c.json(await keys.postGrants(c.get('viewer'), await c.req.json())))

  api.get('/recovery', async (c) => c.json(await keys.recovery(c.get('viewer'))))
  api.put('/recovery/holder', async (c) =>
    c.json(await keys.setRecoveryHolder(c.get('viewer'), await c.req.json())),
  )
  api.put('/recovery/key', async (c) =>
    c.json(await keys.registerRecoveryKey(c.get('viewer'), await c.req.json())),
  )
  api.post('/recovery/requests', async (c) =>
    c.json(await keys.requestRecovery(c.get('viewer'), await c.req.json()), 201),
  )
  api.delete('/recovery/requests/:requestId', async (c) =>
    c.json(await keys.cancelRecovery(c.get('viewer'), id(c.req.param('requestId')))),
  )
  api.get('/recovery/requests/:requestId/material', async (c) =>
    c.json(await keys.recoveryMaterial(c.get('viewer'), id(c.req.param('requestId')))),
  )
  api.post('/recovery/requests/:requestId/envelopes', async (c) =>
    c.json(await keys.postRecovered(c.get('viewer'), id(c.req.param('requestId')), await c.req.json())),
  )
  api.post('/recovery/requests/:requestId/complete', async (c) =>
    c.json(await keys.completeRecovery(c.get('viewer'), id(c.req.param('requestId')))),
  )
  return api
}
