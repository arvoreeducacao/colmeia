import { describe, expect, it, vi } from 'vitest'
import { createReviewAlertService } from './alerts.js'
import { createSlackWebhookNotifier, reviewAlertText } from './slack.js'
import { createInMemoryReviewAlertStore } from './store.js'
import { type EmployerReviewAlert, inboundEmailSchema } from './types.js'

const glassdoorEmail = inboundEmailSchema.parse({
  messageId: '<alert-2@mail.example>',
  from: 'Glassdoor <noreply@glassdoor.com>',
  subject: 'New review',
  text: '★★★★★ "Great place" https://www.glassdoor.com/Reviews/x-RVW90000010.htm',
  receivedAt: '2026-12-15T11:00:00Z',
})

const alert: EmployerReviewAlert = {
  key: 'glassdoor:1',
  source: 'glassdoor',
  kind: 'employee_review',
  count: 1,
  rating: 4.5,
  title: 'Bom <!channel> & rápido',
  url: 'https://www.glassdoor.com/Reviews/x-RVW1.htm?a=1|2',
  receivedAt: '2026-12-15T11:00:00Z',
}

describe('review alert service', () => {
  it('notifies once per review and records it', async () => {
    const store = createInMemoryReviewAlertStore()
    const notify = vi.fn(async () => {})
    const service = createReviewAlertService({ store, notifier: { notify } })
    expect((await service.receive(glassdoorEmail)).status).toBe('notified')
    expect(await service.receive({ ...glassdoorEmail, messageId: '<copy@mail.example>' })).toEqual({
      status: 'duplicate',
      key: 'glassdoor:90000010',
    })
    expect(notify).toHaveBeenCalledTimes(1)
    expect((await store.recent(10)).map((a) => a.key)).toEqual(['glassdoor:90000010'])
  })

  it('ignores mail that is not a review alert', async () => {
    const notify = vi.fn(async () => {})
    const service = createReviewAlertService({
      store: createInMemoryReviewAlertStore(),
      notifier: { notify },
    })
    expect(await service.receive({ ...glassdoorEmail, from: 'x@example.com' })).toEqual({ status: 'ignored' })
    expect(notify).not.toHaveBeenCalled()
  })

  it('keeps the review when the notice fails, and a retry notifies again', async () => {
    const store = createInMemoryReviewAlertStore()
    const notify = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(undefined)
    const service = createReviewAlertService({ store, notifier: { notify } })
    await expect(service.receive(glassdoorEmail)).rejects.toThrow('down')
    expect(await store.recent(10)).toHaveLength(1)
    expect((await service.receive(glassdoorEmail)).status).toBe('notified')
  })
})

describe('review alert message', () => {
  it('escapes text that could mention a channel and keeps the link intact', () => {
    expect(reviewAlertText(alert)).toBe(
      [
        '*Avaliação nova da empresa no Glassdoor*',
        'nota 4,5 de 5 · “Bom &lt;!channel&gt; &amp; rápido”',
        '<https://www.glassdoor.com/Reviews/x-RVW1.htm?a=1%7C2|Ler no Glassdoor>',
      ].join('\n'),
    )
  })

  it('describes a digest of interview reviews without a link', () => {
    expect(
      reviewAlertText({ ...alert, kind: 'interview_review', count: 3, rating: null, title: null, url: null }),
    ).toBe(
      ['*3 avaliações novas de entrevista no Glassdoor*', 'Leia no painel de empresa do Glassdoor.'].join(
        '\n',
      ),
    )
  })
})

describe('slack webhook notifier', () => {
  it('posts the message as json to the webhook', async () => {
    const fetchFn = vi.fn(async () => new Response('ok', { status: 200 }))
    await createSlackWebhookNotifier('https://hooks.example.com/abc', fetchFn).notify(alert)
    const [url, init] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit]
    expect(url.toString()).toBe('https://hooks.example.com/abc')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ text: reviewAlertText(alert), unfurl_links: false })
  })

  it('fails when the webhook answers an error', async () => {
    const fetchFn = vi.fn(async () => new Response('no', { status: 500 }))
    await expect(
      createSlackWebhookNotifier('https://hooks.example.com/abc', fetchFn).notify(alert),
    ).rejects.toThrow('alert webhook answered 500')
  })

  it('refuses a webhook without https', () => {
    expect(() => createSlackWebhookNotifier('http://hooks.example.com/abc')).toThrow()
  })
})
