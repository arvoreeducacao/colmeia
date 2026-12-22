import type { MiddlewareHandler } from 'hono'

const MAX_KEYS = 50_000
export const TRIAL_WINDOW_MS = 60_000
export const TRIAL_CLIENT_LIMIT = 120
export const TRIAL_TOKEN_LIMIT = 60

export class FixedWindowLimiter {
  private readonly hits = new Map<string, { start: number; count: number }>()

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  hit(key: string, now: number): number {
    const current = this.hits.get(key)
    if (!current || now - current.start >= this.windowMs) {
      if (this.hits.size >= MAX_KEYS) this.prune(now)
      this.hits.set(key, { start: now, count: 1 })
      return 0
    }
    current.count += 1
    if (current.count <= this.limit) return 0
    return Math.max(1, Math.ceil((current.start + this.windowMs - now) / 1000))
  }

  private prune(now: number): void {
    for (const [key, value] of this.hits) {
      if (now - value.start >= this.windowMs) this.hits.delete(key)
    }
    if (this.hits.size >= MAX_KEYS) this.hits.clear()
  }
}

export function trialRateLimit(now: () => number = Date.now): MiddlewareHandler {
  const clients = new FixedWindowLimiter(TRIAL_CLIENT_LIMIT, TRIAL_WINDOW_MS)
  const tokens = new FixedWindowLimiter(TRIAL_TOKEN_LIMIT, TRIAL_WINDOW_MS)
  return async (c, next) => {
    const client = c.req.header('cf-connecting-ip')?.trim()
    const at = now()
    const wait = Math.max(
      client ? clients.hit(client, at) : 0,
      tokens.hit(c.req.param('token') ?? '', at),
    )
    if (wait > 0) return c.json({ error: 'too_many_requests' }, 429, { 'retry-after': String(wait) })
    await next()
  }
}
