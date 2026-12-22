import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { TRIAL_CLIENT_LIMIT, TRIAL_TOKEN_LIMIT, TRIAL_WINDOW_MS, trialRateLimit } from './rate-limit.js'

function app() {
  let at = 0
  const api = new Hono()
  api.use(
    '/:token',
    trialRateLimit(() => at),
  )
  api.get('/:token', (c) => c.text('ok'))
  return {
    get: (token: string, ip?: string) =>
      api.request(`/${token}`, { headers: ip ? { 'cf-connecting-ip': ip } : {} }),
    wait: (ms: number) => {
      at += ms
    },
  }
}

describe('trial rate limit', () => {
  it('stops one link that is opened too often and lets it back after the window', async () => {
    const { get, wait } = app()
    for (let i = 0; i < TRIAL_TOKEN_LIMIT; i += 1) expect((await get('a')).status).toBe(200)
    const blocked = await get('a')
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get('retry-after')).toBe('60')
    expect((await get('b')).status).toBe(200)
    wait(TRIAL_WINDOW_MS)
    expect((await get('a')).status).toBe(200)
  })

  it('stops one address that tries many links without touching another address', async () => {
    const { get } = app()
    for (let i = 0; i < TRIAL_CLIENT_LIMIT; i += 1) {
      expect((await get(`t${i}`, '203.0.113.5')).status).toBe(200)
    }
    expect((await get('last', '203.0.113.5')).status).toBe(429)
    expect((await get('other', '203.0.113.6')).status).toBe(200)
  })
})
