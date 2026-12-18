import { describe, expect, it } from 'vitest'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { createSentryReader, nextCursor, sentryConfigOf } from './sentry.js'

const config = { baseUrl: 'https://sentry.example.com', org: 'acme', token: 'sntrys_test' }

const link = (previous: boolean, next: boolean, cursor: string) =>
  `<https://sentry.example.com/x/?cursor=0:0:1>; rel="previous"; results="${previous}"; cursor="0:0:1", ` +
  `<https://sentry.example.com/x/?cursor=${cursor}>; rel="next"; results="${next}"; cursor="${cursor}"`

describe('sentry reader', () => {
  it('walks the cursors of the Link header and marks pending invites inactive', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://sentry.example.com/api/0/organizations/acme/members/': [
        {
          status: 200,
          headers: { link: link(false, true, '0:100:0') },
          body: [
            {
              id: '1',
              email: 'ana@example.com',
              name: 'Ana',
              pending: false,
              user: { email: 'ana@example.com', name: 'Ana Prado', isActive: true },
            },
          ],
        },
        {
          status: 200,
          headers: { link: link(true, false, '0:200:0') },
          body: [
            { id: '2', email: 'invited@example.com', name: '', pending: true, user: null },
            { id: '3', email: 'off@example.com', name: 'Off', pending: false, user: { isActive: false } },
          ],
        },
      ],
    })
    expect(await createSentryReader(config, fetcher).read()).toEqual([
      { id: '1', emails: ['ana@example.com'], name: 'Ana Prado', login: null, active: true },
      { id: '2', emails: ['invited@example.com'], name: null, login: null, active: false },
      { id: '3', emails: ['off@example.com'], name: 'Off', login: null, active: false },
    ])
    expect(calls).toHaveLength(2)
    expect(calls[1]?.url).toContain('cursor=0%3A100%3A0')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer sntrys_test')
    expect(calls.every((call) => call.init?.method === 'GET')).toBe(true)
  })

  it('reads the next cursor only when the next page has results', () => {
    expect(nextCursor(link(false, true, '0:100:0'))).toBe('0:100:0')
    expect(nextCursor(link(false, false, '0:100:0'))).toBeNull()
    expect(nextCursor(null)).toBeNull()
  })

  it('fails with the system and the status only', async () => {
    const { fetcher } = fakeFetch({
      'https://sentry.example.com': [{ status: 401, body: { detail: 'sntrys_test' } }],
    })
    await expect(createSentryReader(config, fetcher).read()).rejects.toThrow(
      'sentry members failed with status 401',
    )
  })

  it('needs the org and the token and defaults the address', () => {
    expect(sentryConfigOf({ SENTRY_ORG: 'acme' })).toBeNull()
    expect(sentryConfigOf({ SENTRY_ORG: 'acme', SENTRY_AUTH_TOKEN: 't' })).toEqual({
      baseUrl: 'https://sentry.io',
      org: 'acme',
      token: 't',
    })
  })
})
