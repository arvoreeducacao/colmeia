import { describe, expect, it } from 'vitest'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { createPostHogReader, posthogConfigOf } from './posthog.js'

const config = { host: 'https://posthog.example.com', apiKey: 'phx_test' }
const member = (uuid: string, email: string, first: string | null, extra: object = {}) => ({
  user: { uuid, email, first_name: first, last_name: first ? 'Prado' : null, ...extra },
})

describe('posthog reader', () => {
  it('follows the next link of the same host with the bearer key', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://posthog.example.com/api/organizations/@current/members/': [
        {
          results: [member('u1', 'ana@example.com', 'Ana')],
          next: 'https://posthog.example.com/api/organizations/@current/members/?limit=100&offset=100',
        },
        { results: [member('u2', 'old@example.com', null, { is_active: false })], next: null },
      ],
    })
    expect(await createPostHogReader(config, fetcher).read()).toEqual([
      { id: 'u1', emails: ['ana@example.com'], name: 'Ana Prado', login: null, active: true },
      { id: 'u2', emails: ['old@example.com'], name: null, login: null, active: false },
    ])
    expect(calls[1]?.url).toContain('offset=100')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer phx_test')
    expect(calls.every((call) => call.init?.method === 'GET')).toBe(true)
  })

  it('refuses a next link on another host so the key never leaves', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://posthog.example.com': [{ results: [], next: 'https://evil.example.net/members/' }],
    })
    await expect(createPostHogReader(config, fetcher).read()).rejects.toThrow('another host')
    expect(calls).toHaveLength(1)
  })

  it('fails with the system and the status only', async () => {
    const { fetcher } = fakeFetch({
      'https://posthog.example.com': [{ status: 403, body: { detail: 'phx_test' } }],
    })
    await expect(createPostHogReader(config, fetcher).read()).rejects.toThrow(
      'posthog members failed with status 403',
    )
  })

  it('needs the host and the key, and the host must be https', () => {
    expect(posthogConfigOf({ POSTHOG_HOST: 'https://posthog.example.com' })).toBeNull()
    expect(posthogConfigOf({ POSTHOG_PERSONAL_API_KEY: 'k' })).toBeNull()
    expect(
      posthogConfigOf({ POSTHOG_HOST: 'https://posthog.example.com/', POSTHOG_PERSONAL_API_KEY: 'k' }),
    ).toEqual({
      host: 'https://posthog.example.com',
      apiKey: 'k',
    })
    expect(() =>
      posthogConfigOf({ POSTHOG_PERSONAL_API_KEY: 'k', POSTHOG_HOST: 'http://posthog.example.com' }),
    ).toThrow('https')
  })
})
