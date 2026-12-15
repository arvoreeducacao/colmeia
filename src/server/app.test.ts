import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'

describe('app', () => {
  it('answers the health check', async () => {
    const response = await createApp().request('/healthz')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
  })
})
