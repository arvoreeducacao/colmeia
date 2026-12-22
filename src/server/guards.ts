import type { MiddlewareHandler } from 'hono'

const readMethods = new Set(['GET', 'HEAD', 'OPTIONS'])
const ownSites = new Set(['same-origin', 'none'])

function sameOrigin(origin: string, baseUrl: string): boolean {
  return URL.canParse(origin) && new URL(origin).origin === new URL(baseUrl).origin
}

export function ownPagesOnly(baseUrl: string): MiddlewareHandler {
  return async (c, next) => {
    if (readMethods.has(c.req.method)) return next()
    const site = c.req.header('sec-fetch-site')
    const origin = c.req.header('origin')
    const allowed = site ? ownSites.has(site) : !origin || sameOrigin(origin, baseUrl)
    if (!allowed) return c.json({ error: 'cross_site_request' }, 403)
    await next()
  }
}

export const appPageHeaders: Readonly<Record<string, string>> = {
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
}
