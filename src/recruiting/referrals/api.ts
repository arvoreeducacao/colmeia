import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { handleError } from '../api.js'
import type { ReferralService } from './service.js'

export const referralInputSchema = z.object({
  openingId: z.uuid(),
  name: z.string().trim().min(2).max(120),
  email: z.email().max(200),
  linkedinUrl: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .default(null)
    .transform((value) => value || null),
  note: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .default(null)
    .transform((value) => value || null),
})

export function createReferralRoutes(referrals: ReferralService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })
  api.get('/', async (c) => c.json(await referrals.mine(c.get('viewer'))))
  api.get('/funnel', async (c) => c.json({ openings: await referrals.funnel(c.get('viewer')) }))
  api.get('/applications/:applicationId', async (c) =>
    c.json({ referral: await referrals.ofApplication(c.get('viewer'), c.req.param('applicationId')) }),
  )
  api.post('/', async (c) => {
    const input = referralInputSchema.parse(await c.req.json())
    return c.json({ referral: await referrals.refer(c.get('viewer'), input) }, 201)
  })
  api.post('/:id/resend', async (c) =>
    c.json({ referral: await referrals.resend(c.get('viewer'), c.req.param('id')) }),
  )
  return api
}

export function createPublicReferralRoutes(referrals: ReferralService): Hono {
  const api = new Hono()
  api.get('/:token', async (c) => {
    const slug = c.req.query('opening') ?? ''
    const invitation = await referrals.invitation(c.req.param('token'), slug)
    c.header('cache-control', 'no-store')
    if (!invitation) return c.json({ error: 'not_found' }, 404)
    return c.json(invitation)
  })
  return api
}
