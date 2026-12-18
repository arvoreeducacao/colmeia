import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'

export const reloadReasons = ['browser_reload', 'chunk_recovery'] as const

const reloadSchema = z.object({
  kind: z.literal('page_reload'),
  reason: z.enum(reloadReasons),
  route: z.string().max(200),
  build: z.string().max(64).nullable(),
})

const idSegment = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i

export function routeShape(route: string): string {
  const path = route.split(/[?#]/)[0] ?? '/'
  return path
    .split('/')
    .map((segment) => (idSegment.test(segment) ? ':id' : segment.replace(/[^\w.-]/g, '')))
    .join('/')
}

export function createClientEventsApi(log: (line: string) => void = console.info): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.post('/', async (c) => {
    const parsed = reloadSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.body(null, 400)
    const { kind, reason, route, build } = parsed.data
    log(JSON.stringify({ event: 'client_event', kind, reason, route: routeShape(route), build }))
    return c.body(null, 204)
  })
  return api
}
