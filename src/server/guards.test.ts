import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { ownPagesOnly } from './guards.js'

const app = new Hono()
app.use('/api/*', ownPagesOnly('https://people.example.com'))
app.all('/api/thing', (c) => c.text('ok'))

const status = async (method: string, headers: Record<string, string>) =>
  (await app.request('/api/thing', { method, headers })).status

describe('requests from our own pages', () => {
  it.each([
    ['same-site', 403],
    ['cross-site', 403],
    ['same-origin', 200],
    ['none', 200],
  ])('answers a write marked %s with %i', async (site, expected) => {
    expect(await status('POST', { 'sec-fetch-site': site })).toBe(expected)
    expect(await status('DELETE', { 'sec-fetch-site': site })).toBe(expected)
  })

  it('compares the origin when the browser does not mark the request', async () => {
    expect(await status('PUT', { origin: 'https://people.example.com' })).toBe(200)
    expect(await status('PUT', { origin: 'https://other.example.com' })).toBe(403)
    expect(await status('PUT', { origin: 'null' })).toBe(403)
  })

  it('leaves reads and clients that are not a browser alone', async () => {
    expect(await status('GET', { 'sec-fetch-site': 'cross-site' })).toBe(200)
    expect(await status('POST', {})).toBe(200)
  })
})
