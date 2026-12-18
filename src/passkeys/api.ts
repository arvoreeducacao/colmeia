import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { type AuthEnv, sessionToken } from '../auth/middleware.js'
import { PasskeyError, type PasskeyErrorCode, type PasskeyService } from './service.js'

const errorStatus: Record<PasskeyErrorCode, ContentfulStatusCode> = {
  forbidden: 403,
  passkey_required: 403,
  registration_closed: 403,
  no_passkey: 409,
  invalid_challenge: 400,
  verification_failed: 400,
  already_registered: 409,
  not_found: 404,
  invalid_input: 400,
}

const credentialIdSchema = z.string().min(1).max(1024)

export function createPasskeysApi(service: PasskeyService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 32 * 1024 }))
  api.onError((error, c) => {
    if (error instanceof PasskeyError) return c.json({ error: error.code }, errorStatus[error.code])
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return c.json({ error: 'invalid_input' }, 400)
    throw error
  })

  api.get('/status', async (c) => c.json(await service.status(c.get('viewer'), sessionToken(c))))
  api.post('/registration/options', async (c) =>
    c.json(await service.registrationOptions(c.get('viewer'), sessionToken(c))),
  )
  api.post('/registration/verify', async (c) =>
    c.json(await service.registrationVerify(c.get('viewer'), sessionToken(c), await c.req.json())),
  )
  api.post('/authentication/options', async (c) =>
    c.json(await service.authenticationOptions(c.get('viewer'), sessionToken(c))),
  )
  api.post('/authentication/verify', async (c) =>
    c.json(await service.authenticationVerify(c.get('viewer'), sessionToken(c), await c.req.json())),
  )
  api.delete('/:credentialId', async (c) =>
    c.json(
      await service.remove(
        c.get('viewer'),
        sessionToken(c),
        credentialIdSchema.parse(c.req.param('credentialId')),
      ),
    ),
  )
  return api
}
