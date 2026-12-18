import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import { isPeopleTeam } from '../flows/policy.js'
import type { SlackChannelList } from '../slack/web-api.js'

const KEY = 'opening_approval_delivery'

export const approvalDeliveryModes = ['direct', 'channel', 'both'] as const

export const approvalDeliverySchema = z.object({
  mode: z.enum(approvalDeliveryModes),
  channel: z
    .object({ id: z.string().regex(/^[CG][A-Z0-9]{4,}$/), name: z.string().trim().min(1).max(80) })
    .nullable(),
})
export type ApprovalDelivery = z.infer<typeof approvalDeliverySchema>

export const defaultApprovalDelivery: ApprovalDelivery = { mode: 'direct', channel: null }

export const sendsDirect = (delivery: ApprovalDelivery) => delivery.mode !== 'channel' || !delivery.channel

export const deliveryChannel = (delivery: ApprovalDelivery) =>
  delivery.mode === 'direct' ? null : delivery.channel

export type ApprovalDeliveryStore = {
  get(): Promise<ApprovalDelivery>
  save(delivery: ApprovalDelivery): Promise<void>
}

export function createApprovalDeliveryStore(pool: Pool): ApprovalDeliveryStore {
  return {
    async get() {
      const { rows } = await pool.query<{ value: unknown }>(
        'SELECT value FROM recruiting_settings WHERE key = $1',
        [KEY],
      )
      const parsed = approvalDeliverySchema.safeParse(rows[0]?.value)
      return parsed.success ? parsed.data : defaultApprovalDelivery
    },
    async save(delivery) {
      await pool.query(
        `INSERT INTO recruiting_settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [KEY, JSON.stringify(delivery)],
      )
    },
  }
}

export function createApprovalDeliveryRoutes(deps: {
  store: ApprovalDeliveryStore
  channels: () => SlackChannelList | null
}): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.use('*', async (c, next) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    await next()
  })

  app.get('/approval-delivery', async (c) => {
    const list = deps.channels()
    const channels = list ? await list.memberChannels().catch(() => null) : null
    return c.json({ delivery: await deps.store.get(), slack: list !== null, channels })
  })

  app.put('/approval-delivery', async (c) => {
    const parsed = approvalDeliverySchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400)
    const delivery = parsed.data
    if (delivery.mode !== 'direct' && !delivery.channel) return c.json({ error: 'channel_required' }, 400)
    await deps.store.save(delivery.mode === 'direct' ? { mode: 'direct', channel: null } : delivery)
    return c.json({ delivery: await deps.store.get() })
  })

  return app
}
