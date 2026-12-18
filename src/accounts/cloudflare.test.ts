import { describe, expect, it } from 'vitest'
import { cloudflareConfigOf, createCloudflareReader } from './cloudflare.js'
import { fakeFetch, headerOf } from './fake-fetch.js'

const config = { accountId: 'acc1', token: 'cf-token' }

describe('cloudflare reader', () => {
  it('reads every page and counts only accepted members as active', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://api.cloudflare.com/client/v4/accounts/acc1/members': [
        {
          result: [
            {
              id: 'm1',
              status: 'accepted',
              user: { email: 'ana@example.com', first_name: 'Ana', last_name: 'Prado' },
            },
          ],
          result_info: { total_pages: 2 },
        },
        {
          result: [
            {
              id: 'm2',
              status: 'pending',
              user: { email: 'new@example.com', first_name: null, last_name: null },
            },
          ],
          result_info: { total_pages: 2 },
        },
      ],
    })
    expect(await createCloudflareReader(config, fetcher).read()).toEqual([
      { id: 'm1', emails: ['ana@example.com'], name: 'Ana Prado', login: null, active: true },
      { id: 'm2', emails: ['new@example.com'], name: null, login: null, active: false },
    ])
    expect(calls[0]?.url).toContain('per_page=50&page=1')
    expect(calls[1]?.url).toContain('page=2')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer cf-token')
    expect(calls.every((call) => call.init?.method === 'GET')).toBe(true)
  })

  it('fails with the system and the status only', async () => {
    const { fetcher } = fakeFetch({
      'https://api.cloudflare.com': [{ status: 403, body: { errors: ['cf-token'] } }],
    })
    await expect(createCloudflareReader(config, fetcher).read()).rejects.toThrow(
      'cloudflare members failed with status 403',
    )
  })

  it('needs the account and the token', () => {
    expect(cloudflareConfigOf({ CLOUDFLARE_ACCOUNT_ID: 'a' })).toBeNull()
    expect(cloudflareConfigOf({ CLOUDFLARE_ACCOUNT_ID: 'a', CLOUDFLARE_API_TOKEN: 't' })).toEqual({
      accountId: 'a',
      token: 't',
    })
  })
})
