import { describe, expect, it, vi } from 'vitest'
import { createClientEventsApi, routeShape } from './api.js'

describe('client events', () => {
  it('hides ids and query strings in the route', () => {
    expect(routeShape('/people/0b6f1c2e-3a4d-4e5f-8a9b-1c2d3e4f5a6b/reviews?tab=1')).toBe(
      '/people/:id/reviews',
    )
    expect(routeShape('/tracks')).toBe('/tracks')
  })

  it('logs a reload with route, reason and build only', async () => {
    const log = vi.fn()
    const api = createClientEventsApi(log)
    const response = await api.request('/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'page_reload',
        reason: 'browser_reload',
        route: '/tracks?track=security',
        build: 'abc123',
        email: 'someone@example.com',
      }),
    })
    expect(response.status).toBe(204)
    expect(JSON.parse(log.mock.calls[0]?.[0])).toEqual({
      event: 'client_event',
      kind: 'page_reload',
      reason: 'browser_reload',
      route: '/tracks',
      build: 'abc123',
    })
  })

  it('refuses anything else', async () => {
    const log = vi.fn()
    const response = await createClientEventsApi(log).request('/', { method: 'POST', body: '{"kind":"x"}' })
    expect(response.status).toBe(400)
    expect(log).not.toHaveBeenCalled()
  })
})
