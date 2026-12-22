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
    expect(loadReviewAlertConfig(env)).toEqual({
      inboundToken: token,
      webhookUrl: webhook,
      sender: null,
    })
  })

  it('takes the token alone and refuses a webhook without it', () => {
    expect(loadReviewAlertConfig({ CAREERS_REVIEW_INBOUND_TOKEN: token })).toEqual({
      inboundToken: token,
      webhookUrl: null,
      sender: null,
    })
    expect(() => loadReviewAlertConfig({ CAREERS_REVIEW_ALERT_WEBHOOK_URL: webhook })).toThrow('needs')
  })

  it('takes the sender mailbox and its script only together', () => {
    const sender = {
      CAREERS_REVIEW_SENDER_EMAIL: ' Reviews@Company.example ',
      CAREERS_REVIEW_SENDER_CLIENT_ID: 'script-client',
    }
    expect(loadReviewAlertConfig({ ...env, ...sender })?.sender).toEqual({
      email: 'reviews@company.example',
      clientId: 'script-client',
    })
    expect(() => loadReviewAlertConfig({ ...env, CAREERS_REVIEW_SENDER_EMAIL: 'a@b.example' })).toThrow(
      'together',
    )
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

  it('uses the notifier it receives and keeps the review when there is nobody to tell', async () => {
    const tokenOnly = { CAREERS_REVIEW_INBOUND_TOKEN: token }
    const notify = vi.fn(async () => {})
    const post = (app: ReturnType<typeof createReviewAlerts>) =>
      app?.request('/inbound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(email),
      })
    const told = await post(createReviewAlerts({ env: tokenOnly, notifier: { notify } }))
    expect(await told?.json()).toEqual({ status: 'notified' })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(await (await post(createReviewAlerts({ env: tokenOnly })))?.json()).toEqual({ status: 'stored' })
  })
})
