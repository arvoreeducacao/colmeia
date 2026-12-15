import { describe, expect, it, vi } from 'vitest'
import { createReviewAlerts, loadReviewAlertConfig } from './index.js'

const token = 'test-token-with-at-least-32-characters'
const webhook = 'https://hooks.example/services/T000/B000/xyz'
const env = { CAREERS_REVIEW_INBOUND_TOKEN: token, CAREERS_REVIEW_ALERT_WEBHOOK_URL: webhook }
const email = {
  messageId: '<alert-9@mail.example>',
  from: 'Glassdoor <noreply@glassdoor.com>',
  subject: 'New review',
  text: 'Colmeia Exemplo has a new review.\nhttps://www.glassdoor.com/Reviews/x-RVW90000099.htm',
  receivedAt: '2026-12-15T12:00:00Z',
}

describe('review alert configuration', () => {
  it('stays off when neither variable is set', () => {
    expect(loadReviewAlertConfig({})).toBeNull()
    expect(createReviewAlerts({ env: {} })).toBeNull()
  })

  it('reads the token and the webhook', () => {
    expect(loadReviewAlertConfig(env)).toEqual({ inboundToken: token, webhookUrl: webhook })
  })

  it('refuses half a configuration', () => {
    expect(() => loadReviewAlertConfig({ CAREERS_REVIEW_INBOUND_TOKEN: token })).toThrow('set both')
    expect(() => loadReviewAlertConfig({ CAREERS_REVIEW_ALERT_WEBHOOK_URL: webhook })).toThrow('set both')
  })

  it('refuses a short token and a webhook without https', () => {
    expect(() => createReviewAlerts({ env: { ...env, CAREERS_REVIEW_INBOUND_TOKEN: 'short' } })).toThrow()
    expect(() =>
      createReviewAlerts({ env: { ...env, CAREERS_REVIEW_ALERT_WEBHOOK_URL: 'http://hooks.example/x' } }),
    ).toThrow('https')
  })
})

describe('review alert routes', () => {
  it('posts a new review to the webhook once', async () => {
    const fetchFn = vi.fn(async () => new Response('ok'))
    const app = createReviewAlerts({ env, fetch: fetchFn as unknown as typeof fetch })
    const post = () =>
      app?.request('/inbound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(email),
      })
    expect(await (await post())?.json()).toEqual({ status: 'notified' })
    expect(await (await post())?.json()).toEqual({ status: 'duplicate' })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })
})
