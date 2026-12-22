import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { invalidLandingPage, landingPage } from './landing-page.js'
import { TrackEmailError, type TrackEmailErrorCode, type TrackEmailService } from './service.js'

const key = z.string().min(1).max(80)
const testBody = z.object({ scenarioKey: key })
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/)
const actionSchema = z.enum(['start', 'pause', 'resume', 'finish'])

const openedBody = z.object({ token: tokenSchema })
const decisionSchema = z.enum(['approve', 'reject'])
const settingsBody = z
  .object({ review: z.boolean(), allPaused: z.boolean() })
  .partial()
  .refine((value) => Object.keys(value).length > 0)

const statusByCode: Record<TrackEmailErrorCode, 403 | 404 | 409 | 422> = {
  forbidden: 403,
  not_found: 404,
  invalid_state: 409,
  no_audience: 422,
  no_scenario: 422,
  no_sender: 422,
  invalid_plan: 422,
}

async function body<T extends z.ZodType>(c: Context<AuthEnv>, schema: T): Promise<z.infer<T> | undefined> {
  const raw = await c.req.json().catch(() => undefined)
  const parsed = schema.safeParse(raw ?? {})
  return parsed.success ? parsed.data : undefined
}

export function createTrackEmailRoutes(service: TrackEmailService): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.onError((error, c) => {
    if (error instanceof TrackEmailError) return c.json({ error: error.code }, statusByCode[error.code])
    throw error
  })

  app.get('/emails', async (c) => c.json(await service.board(c.get('viewer'))))

  app.post('/me/emails/opened', async (c) => {
    const input = await body(c, openedBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json({ ok: await service.openOwn(c.get('viewer').personId, input.token) })
  })

  app.get('/tracks/:trackId/emails', async (c) =>
    c.json(await service.trackBoard(c.get('viewer'), c.req.param('trackId'))),
  )

  app.put('/tracks/:trackId/emails/settings', async (c) => {
    const input = await body(c, settingsBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.changeSettings(c.get('viewer'), c.req.param('trackId'), input))
  })

  app.post('/tracks/:trackId/emails/groups/:groupId/:decision', async (c) => {
    const decision = decisionSchema.safeParse(c.req.param('decision'))
    if (!decision.success) return c.json({ error: 'not_found' }, 404)
    const { trackId, groupId } = c.req.param()
    return c.json(await service.review(c.get('viewer'), trackId, groupId, decision.data))
  })

  app.post('/emails/test', async (c) => {
    const input = await body(c, testBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.sendTest(c.get('viewer'), input.scenarioKey))
  })

  app.post('/tracks/:trackId/emails/:action', async (c) => {
    const action = actionSchema.safeParse(c.req.param('action'))
    if (!action.success) return c.json({ error: 'not_found' }, 404)
    return c.json(await service.run(c.get('viewer'), c.req.param('trackId'), action.data))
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

export function createBaitPublicRoutes(service: TrackEmailService): Hono {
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
