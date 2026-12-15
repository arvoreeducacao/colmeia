import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { invalidLandingPage, landingPage } from './landing-page.js'
import { planSchema } from './plan.js'
import { PhishingError, type PhishingErrorCode, type PhishingService } from './service.js'

const key = z.string().min(1).max(80)
const campaignBody = z.object({
  name: z.string().trim().min(1).max(80),
  scenarioKeys: z.array(key).min(1).max(20),
  audience: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('everyone') }),
    z.object({ kind: z.literal('teams'), teamIds: z.array(z.uuid()).min(1).max(200) }),
    z.object({ kind: z.literal('positions'), positionIds: z.array(z.uuid()).min(1).max(200) }),
    z.object({ kind: z.literal('people'), personIds: z.array(z.uuid()).min(1).max(500) }),
    z.object({ kind: z.literal('security_trained') }),
  ]),
  plan: planSchema.optional(),
})
const testBody = z.object({ scenarioKey: key })
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/)

const statusByCode: Record<PhishingErrorCode, 403 | 404 | 409 | 422> = {
  forbidden: 403,
  not_found: 404,
  invalid_state: 409,
  no_audience: 422,
  no_scenario: 422,
  invalid_plan: 422,
}

async function body<T extends z.ZodType>(c: Context<AuthEnv>, schema: T): Promise<z.infer<T> | undefined> {
  const raw = await c.req.json().catch(() => undefined)
  const parsed = schema.safeParse(raw ?? {})
  return parsed.success ? parsed.data : undefined
}

export function createPhishingRoutes(service: PhishingService): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.onError((error, c) => {
    if (error instanceof PhishingError) return c.json({ error: error.code }, statusByCode[error.code])
    throw error
  })

  app.get('/', async (c) => c.json(await service.board(c.get('viewer'))))

  app.post('/campaigns', async (c) => {
    const input = await body(c, campaignBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.createCampaign(c.get('viewer'), input), 201)
  })

  app.put('/campaigns/:campaignId', async (c) => {
    const input = await body(c, campaignBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.updateCampaign(c.get('viewer'), c.req.param('campaignId'), input))
  })

  const action = (path: string, run: (id: string, c: Context<AuthEnv>) => Promise<unknown>) =>
    app.post(`/campaigns/:campaignId/${path}`, async (c) => c.json(await run(c.req.param('campaignId'), c)))

  action('start', (id, c) => service.startCampaign(c.get('viewer'), id))
  action('pause', (id, c) => service.pauseCampaign(c.get('viewer'), id))
  action('resume', (id, c) => service.resumeCampaign(c.get('viewer'), id))
  action('finish', (id, c) => service.finishCampaign(c.get('viewer'), id))

  app.post('/test', async (c) => {
    const input = await body(c, testBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.sendTest(c.get('viewer'), input.scenarioKey))
  })

  return app
}

const headers = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
}

export function createPhishingPublicRoutes(service: PhishingService): Hono {
  const app = new Hono()

  app.get('/:token', async (c) => {
    const token = tokenSchema.safeParse(c.req.param('token'))
    const landing = token.success ? await service.landing(token.data) : undefined
    if (!landing) return c.html(invalidLandingPage(), 404, headers)
    return c.html(landingPage(landing, `./${encodeURIComponent(token.data ?? '')}`), 200, headers)
  })

  app.post('/:token/report', async (c) => {
    const token = tokenSchema.safeParse(c.req.param('token'))
    if (!token.success || !(await service.report(token.data)))
      return c.html(invalidLandingPage(), 404, headers)
    return c.redirect(`../${encodeURIComponent(token.data)}`, 303)
  })

  app.post('/:token/submit', async (c) => {
    const token = tokenSchema.safeParse(c.req.param('token'))
    const retrain = token.success ? await service.submit(token.data) : undefined
    if (retrain === undefined || !token.success) return c.html(invalidLandingPage(), 404, headers)
    return c.redirect(retrain ?? `../${encodeURIComponent(token.data)}`, 303)
  })

  return app
}
