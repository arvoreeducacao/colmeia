import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import { isPeopleTeam } from '../flows/policy.js'
import type { Opening } from './types.js'

const KEY = 'message_approval'

export const messageKinds = ['outreach', 'conversation', 'feedback'] as const
export const messageKindSchema = z.enum(messageKinds)
export type MessageKind = z.infer<typeof messageKindSchema>

export const messageApprovalSchema = z.strictObject({
  outreach: z.boolean(),
  conversation: z.boolean(),
  feedback: z.boolean(),
})
export type MessageApproval = z.infer<typeof messageApprovalSchema>

export const defaultMessageApproval: MessageApproval = {
  outreach: true,
  conversation: true,
  feedback: true,
}

export type MessageApprovalStore = {
  get(): Promise<MessageApproval>
  save(approval: MessageApproval): Promise<void>
}

export function createMessageApprovalStore(pool: Pool): MessageApprovalStore {
  return {
    async get() {
      const { rows } = await pool.query<{ value: unknown }>(
        'SELECT value FROM recruiting_settings WHERE key = $1',
        [KEY],
      )
      const parsed = messageApprovalSchema.safeParse(rows[0]?.value)
      return parsed.success ? parsed.data : defaultMessageApproval
    },
    async save(approval) {
      await pool.query(
        `INSERT INTO recruiting_settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [KEY, JSON.stringify(approval)],
      )
    },
  }
}

export function approvalOf(
  opening: Pick<Opening, 'messageApproval'>,
  standard: MessageApproval,
): MessageApproval {
  return { ...standard, ...opening.messageApproval }
}

export function createMessageApprovalRoutes(store: MessageApprovalStore): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.use('*', async (c, next) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    await next()
  })

  app.get('/', async (c) => c.json({ approval: await store.get() }))

  app.put('/', async (c) => {
    const parsed = messageApprovalSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400)
    await store.save(parsed.data)
    return c.json({ approval: await store.get() })
  })

  return app
}
