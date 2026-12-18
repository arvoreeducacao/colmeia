import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { createRecruitingHooks } from './api.js'
import type { RecruitingServices } from './services.js'

describe('recruiting hooks body limit', () => {
  it('stays on its own paths and leaves the other hooks with their own limit', async () => {
    const app = new Hono()
    app.route('/hooks', createRecruitingHooks({ services: {} as RecruitingServices }))
    app.post('/hooks/conversations', async (c) => c.json({ size: (await c.req.text()).length }))
    const body = 'x'.repeat(600_000)
    const response = await app.request('/hooks/conversations', {
      method: 'POST',
      body,
      headers: { 'content-length': String(body.length) },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ size: 600_000 })
  })
})
