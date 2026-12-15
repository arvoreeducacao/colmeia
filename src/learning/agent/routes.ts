import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { type SecurityAgent, SecurityAgentError } from './agent.js'

const answerBody = z.object({ text: z.string().trim().min(1).max(4000) })

export function createSecurityAgentRoutes(agent: SecurityAgent): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.onError((error, c) => {
    if (error instanceof SecurityAgentError) return c.json({ error: error.code }, 429)
    throw error
  })

  app.post('/answer', async (c) => {
    const parsed = answerBody.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await agent.answer(c.get('viewer'), parsed.data.text))
  })

  return app
}
