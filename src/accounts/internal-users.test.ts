import { describe, expect, it } from 'vitest'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { createInternalUsersReader, internalUsersConfigOf } from './internal-users.js'

const config = { baseUrl: 'https://crm.example.com/api', apiKey: 'key-1' }

describe('internal users reader', () => {
  it('reads the users of the system with its own key, read only', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://crm.example.com/api/internal/colmeia/users': [
        {
          users: [
            { id: 12, email: 'ana@example.com', name: 'Ana Prado', active: true },
            { id: 'u-34', email: null, name: ' ', active: false },
          ],
        },
      ],
    })
    expect(await createInternalUsersReader('crm', config, fetcher).read()).toEqual([
      { id: '12', emails: ['ana@example.com'], name: 'Ana Prado', login: null, active: true },
      { id: 'u-34', emails: [], name: null, login: null, active: false },
    ])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.init?.method).toBe('GET')
    expect(calls[0]?.init?.redirect).toBe('manual')
    expect(headerOf(calls[0], 'x-api-key')).toBe('key-1')
  })

  it('passes the Access service token when it is set', async () => {
    const { fetcher, calls } = fakeFetch({ 'https://crm.example.com': [{ users: [] }] })
    const withAccess = internalUsersConfigOf('crm', {
      CRM_COLMEIA_URL: 'https://crm.example.com/api',
      CRM_COLMEIA_KEY: 'key-1',
      INTERNAL_ACCESS_CLIENT_ID: 'id-1.access',
      INTERNAL_ACCESS_CLIENT_SECRET: 'secret-1',
    })
    await createInternalUsersReader('crm', withAccess ?? config, fetcher).read()
    expect(headerOf(calls[0], 'cf-access-client-id')).toBe('id-1.access')
    expect(headerOf(calls[0], 'cf-access-client-secret')).toBe('secret-1')
    expect(headerOf(calls[0], 'x-api-key')).toBe('key-1')
  })

  it('fails with the system and the status only', async () => {
    const { fetcher } = fakeFetch({
      'https://crm.example.com': [{ status: 401, body: { secret: 'key-1' } }],
    })
    const failure = await createInternalUsersReader('crm', config, fetcher)
      .read()
      .catch((error: Error) => error)
    expect((failure as Error).message).toBe('crm users failed with status 401')
  })

  it('refuses an answer without the users list', async () => {
    const { fetcher } = fakeFetch({ 'https://crm.example.com': [{ admins: [] }] })
    await expect(createInternalUsersReader('crm', config, fetcher).read()).rejects.toThrow(
      'crm users returned an unexpected answer',
    )
  })

  it('needs both the address and the key of the system', () => {
    expect(internalUsersConfigOf('polen', { POLEN_COLMEIA_URL: 'https://polen.example.com/' })).toBeNull()
    expect(
      internalUsersConfigOf('polen', {
        POLEN_COLMEIA_URL: 'https://polen.example.com/',
        POLEN_COLMEIA_KEY: 'k',
      }),
    ).toEqual({ baseUrl: 'https://polen.example.com', apiKey: 'k', accessHeaders: {} })
    expect(() =>
      internalUsersConfigOf('superautor', {
        SUPERAUTOR_COLMEIA_URL: 'http://superautor.example.com',
        SUPERAUTOR_COLMEIA_KEY: 'k',
      }),
    ).toThrow('SUPERAUTOR_COLMEIA_URL must be an https URL')
  })
})
