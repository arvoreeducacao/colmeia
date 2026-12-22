import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { FlowError } from '../flows/engine.js'
import { JourneyBoard, type JourneyBoardDeps } from './service.js'

const statusOf: Partial<Record<FlowError['code'], ContentfulStatusCode>> = {
  not_found: 404,
  forbidden: 403,
}

export function createJourneyApi(board: JourneyBoard): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    const status = error instanceof FlowError ? statusOf[error.code] : undefined
    if (error instanceof FlowError && status) return c.json({ error: error.code }, status)
    throw error
  })
  api.get('/', async (c) => c.json({ journeys: await board.board(c.get('viewer')) }))
  api.get('/mine', async (c) => c.json(await board.mine(c.get('viewer'))))
  api.get('/:requestId', async (c) => {
    const id = z.uuid().safeParse(c.req.param('requestId'))
    if (!id.success) return c.json({ error: 'not_found' }, 404)
    return c.json(await board.ofRequest(c.get('viewer'), id.data))
  })
  return api
}

export function createJourneyModule(deps: JourneyBoardDeps) {
  const board = new JourneyBoard(deps)
  return { board, routes: createJourneyApi(board) }
}

export type JourneyModule = ReturnType<typeof createJourneyModule>
