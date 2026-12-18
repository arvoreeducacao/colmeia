import { describe, expect, it } from 'vitest'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { createHubSpotReader, hubspotConfigOf } from './hubspot.js'

describe('hubspot reader', () => {
  it('pages with after and honors a deactivated flag', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://api.hubapi.com/settings/v3/users/': [
        {
          results: [
            { id: '10', email: 'ana@example.com', firstName: 'Ana', lastName: 'Prado', superAdmin: true },
          ],
          paging: { next: { after: 'cursor-2' } },
        },
        { results: [{ id: '11', email: 'old@example.com', isDeactivated: true }] },
      ],
    })
    expect(await createHubSpotReader({ token: 'pat-test' }, fetcher).read()).toEqual([
      { id: '10', emails: ['ana@example.com'], name: 'Ana Prado', login: null, active: true },
      { id: '11', emails: ['old@example.com'], name: null, login: null, active: false },
    ])
    expect(calls[1]?.url).toContain('after=cursor-2')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer pat-test')
    expect(calls.every((call) => call.init?.method === 'GET')).toBe(true)
  })

  it('fails with the system and the status only', async () => {
    const { fetcher } = fakeFetch({
      'https://api.hubapi.com': [{ status: 403, body: { message: 'pat-test' } }],
    })
    await expect(createHubSpotReader({ token: 'pat-test' }, fetcher).read()).rejects.toThrow(
      'hubspot users failed with status 403',
    )
  })

  it('turns on with the token', () => {
    expect(hubspotConfigOf({})).toBeNull()
    expect(hubspotConfigOf({ HUBSPOT_ACCESS_TOKEN: 't' })).toEqual({ token: 't' })
  })
})
