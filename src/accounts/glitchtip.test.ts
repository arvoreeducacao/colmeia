import { describe, expect, it } from 'vitest'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { createGlitchtipReader, glitchtipConfigOf, nextCursor } from './glitchtip.js'

const config = { baseUrl: 'https://glitchtip.example.com', org: 'acme', token: 'glitchtip_test' }

const link = (previous: boolean, next: boolean, cursor: string) =>
  `<https://glitchtip.example.com/x/?cursor=0:0:1>; rel="previous"; results="${previous}"; cursor="0:0:1", ` +
  `<https://glitchtip.example.com/x/?cursor=${cursor}>; rel="next"; results="${next}"; cursor="${cursor}"`

describe('glitchtip reader', () => {
  it('walks the cursors of the Link header and marks pending invites inactive', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://glitchtip.example.com/api/0/organizations/acme/members/': [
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
            {
              id: 3,
              email: 'off@example.com',
              name: 'Off',
              pending: false,
              user: { id: 30, isActive: false },
            },
          ],
        },
      ],
    })
    expect(await createGlitchtipReader(config, fetcher).read()).toEqual([
      { id: '1', emails: ['ana@example.com'], name: 'Ana Prado', login: null, active: true },
      { id: '2', emails: ['invited@example.com'], name: null, login: null, active: false },
      { id: '3', emails: ['off@example.com'], name: 'Off', login: null, active: false },
    ])
    expect(calls).toHaveLength(2)
    expect(calls[1]?.url).toContain('cursor=0%3A100%3A0')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer glitchtip_test')
    expect(calls.every((call) => call.init?.method === 'GET')).toBe(true)
  })

  it('reads the next cursor only when the next page has results', () => {
    expect(nextCursor(link(false, true, '0:100:0'))).toBe('0:100:0')
    expect(nextCursor(link(false, false, '0:100:0'))).toBeNull()
    expect(nextCursor(null)).toBeNull()
  })

  it('fails with the system and the status only', async () => {
    const { fetcher } = fakeFetch({
      'https://glitchtip.example.com': [{ status: 401, body: { detail: 'glitchtip_test' } }],
    })
    await expect(createGlitchtipReader(config, fetcher).read()).rejects.toThrow(
      'glitchtip members failed with status 401',
    )
  })

  it('needs the address, the org and the token', () => {
    expect(glitchtipConfigOf({ GLITCHTIP_ORG: 'acme', GLITCHTIP_TOKEN: 't' })).toBeNull()
    expect(
      glitchtipConfigOf({ GLITCHTIP_URL: 'https://glitchtip.example.com', GLITCHTIP_TOKEN: 't' }),
    ).toBeNull()
    expect(
      glitchtipConfigOf({
        GLITCHTIP_URL: 'https://glitchtip.example.com/',
        GLITCHTIP_ORG: 'acme',
        GLITCHTIP_TOKEN: 't',
      }),
    ).toEqual({ baseUrl: 'https://glitchtip.example.com', org: 'acme', token: 't', accessHeaders: {} })
  })

  it('refuses an address that is not https', () => {
    expect(() =>
      glitchtipConfigOf({
        GLITCHTIP_URL: 'http://glitchtip.example.com',
        GLITCHTIP_ORG: 'acme',
        GLITCHTIP_TOKEN: 't',
      }),
    ).toThrow('GLITCHTIP_URL must be an https URL')
  })

  it('sends the Access service token with the bearer token when the address sits behind Access', async () => {
    const env = {
      GLITCHTIP_URL: 'https://glitchtip.example.com',
      GLITCHTIP_ORG: 'acme',
      GLITCHTIP_TOKEN: 'glitchtip_test',
      INTERNAL_ACCESS_CLIENT_ID: 'access-id',
      INTERNAL_ACCESS_CLIENT_SECRET: 'access-value',
    }
    const behindAccess = glitchtipConfigOf(env)
    if (!behindAccess) throw new Error('config expected')
    const { fetcher, calls } = fakeFetch({
      'https://glitchtip.example.com/api/0/organizations/acme/members/': [{ status: 200, body: [] }],
    })
    expect(await createGlitchtipReader(behindAccess, fetcher).read()).toEqual([])
    expect(headerOf(calls[0], 'cf-access-client-id')).toBe('access-id')
    expect(headerOf(calls[0], 'cf-access-client-secret')).toBe('access-value')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer glitchtip_test')
  })
})
