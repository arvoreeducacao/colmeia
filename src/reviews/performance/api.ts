import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import {
  PerformanceError,
  type PerformanceErrorCode,
  type PerformanceService,
  reviewScopes,
} from './service.js'

const errorStatus: Record<PerformanceErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
}

function handleError(error: unknown): { status: ContentfulStatusCode; body: { error: string } } {
  if (error instanceof PerformanceError)
    return { status: errorStatus[error.code], body: { error: error.code } }
  if (error instanceof z.ZodError) return { status: 400, body: { error: 'invalid_input' } }
  throw error
}

const idSchema = z.uuid()
const scopeSchema = z.enum(reviewScopes).default('all')

export function createPerformanceApi(service: PerformanceService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 64 * 1024 }))
  api.onError((error, c) => {
    const { status, body } = handleError(error)
    return c.json(body, status)
  })
  const id = (value: string) => idSchema.parse(value)
  const scope = (value: string | undefined) => scopeSchema.parse(value)

  api.get('/cycles', async (c) => c.json(await service.cycles(c.get('viewer'), scope(c.req.query('scope')))))
  api.get('/cycles/model', (c) => c.json(service.starterModel()))
  api.get('/cycles/proposal', async (c) => c.json({ proposal: await service.proposal(c.get('viewer')) }))
  api.post('/cycles', async (c) =>
    c.json(await service.createCycle(c.get('viewer'), await c.req.json()), 201),
  )
  api.get('/cycles/:id', async (c) =>
    c.json(await service.cycle(c.get('viewer'), id(c.req.param('id')), scope(c.req.query('scope')))),
  )
  api.get('/cycles/:id/calibration', async (c) =>
    c.json(await service.calibrationSuggestions(c.get('viewer'), id(c.req.param('id')))),
  )
  api.put('/cycles/:id', async (c) =>
    c.json(await service.updateCycle(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.post('/cycles/:id/open', async (c) =>
    c.json(await service.openCycle(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/cycles/:id/close', async (c) =>
    c.json(await service.closeCycle(c.get('viewer'), id(c.req.param('id')))),
  )
  api.get('/mine', async (c) => c.json(await service.mine(c.get('viewer'))))
  api.get('/self', async (c) => c.json(await service.selfReviews(c.get('viewer'))))
  api.put('/self/:id', async (c) =>
    c.json(await service.editSelf(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.post('/self/:id/sign', async (c) =>
    c.json(await service.signSelf(c.get('viewer'), id(c.req.param('id')))),
  )
  api.get('/:id', async (c) => c.json(await service.review(c.get('viewer'), id(c.req.param('id')))))
  api.put('/:id', async (c) =>
    c.json(await service.edit(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.post('/:id/sign', async (c) => c.json(await service.sign(c.get('viewer'), id(c.req.param('id')))))
  api.put('/:id/placement', async (c) =>
    c.json(await service.calibrate(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.delete('/:id/placement', async (c) =>
    c.json(await service.uncalibrate(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/:id/close', async (c) => c.json(await service.close(c.get('viewer'), id(c.req.param('id')))))
  return api
}
