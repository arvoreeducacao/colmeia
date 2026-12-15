import { describe, expect, it, vi } from 'vitest'
import type { ReviewAlertService } from './alerts.js'
import { createReviewAlertsApi } from './api.js'

const token = 'test-token-with-at-least-32-characters'
const email = {
  messageId: '<alert-3@mail.example>',
  from: 'Glassdoor <noreply@glassdoor.com>',
  subject: 'New review',
  text: 'New review https://www.glassdoor.com/Reviews/x-RVW90000020.htm',
  receivedAt: '2026-12-15T12:00:00Z',
}

const post = (app: ReturnType<typeof createReviewAlertsApi>, body: unknown, auth = `Bearer ${token}`) =>
  app.request('/inbound', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const serviceWith = (receive: ReviewAlertService['receive']) =>
  createReviewAlertsApi({ service: { receive }, inboundToken: token })

describe('review alerts inbound api', () => {
  it('accepts an email with the right token and reports what happened', async () => {
    const receive = vi.fn(async () => ({ status: 'ignored' as const }))
    const response = await post(serviceWith(receive), email)
    expect(response.status).toBe(202)
    expect(await response.json()).toEqual({ status: 'ignored' })
    expect(receive).toHaveBeenCalledWith(
      expect.objectContaining({ messageId: '<alert-3@mail.example>', html: null }),
    )
  })

  it('refuses a request without the token or with another token', async () => {
    const receive = vi.fn()
    expect((await post(serviceWith(receive), email, '')).status).toBe(401)
    expect((await post(serviceWith(receive), email, 'Bearer wrong-token')).status).toBe(401)
    expect(receive).not.toHaveBeenCalled()
  })

  it('refuses a body that is not an email', async () => {
    const receive = vi.fn()
    expect((await post(serviceWith(receive), { subject: 'x' })).status).toBe(400)
    expect((await post(serviceWith(receive), 'not json')).status).toBe(400)
    expect(receive).not.toHaveBeenCalled()
  })

  it('answers 502 when the notice fails, so the mail provider retries', async () => {
    const response = await post(
      serviceWith(async () => {
        throw new Error('down')
      }),
      email,
    )
    expect(response.status).toBe(502)
  })

  it('refuses a short inbound token', () => {
    expect(() => createReviewAlertsApi({ service: { receive: vi.fn() }, inboundToken: 'short' })).toThrow()
  })
})
