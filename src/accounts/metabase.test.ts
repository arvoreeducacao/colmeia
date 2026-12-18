import { describe, expect, it } from 'vitest'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { createMetabaseReader, metabaseConfigOf } from './metabase.js'

const config = { baseUrl: 'https://bi.example.com', apiKey: 'mb-key' }

describe('metabase reader', () => {
  it('reads the active users with a key of a group without admin', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://bi.example.com/api/user/recipients': [
        {
          data: [
            {
              id: 1,
              email: 'ana@example.com',
              first_name: 'Ana',
              last_name: 'Prado',
              common_name: 'Ana Prado',
            },
            { id: 2, email: 'bt@example.com', first_name: null, last_name: null, common_name: 'bt' },
          ],
        },
      ],
    })
    expect(await createMetabaseReader(config, fetcher).read()).toEqual([
      { id: '1', emails: ['ana@example.com'], name: 'Ana Prado', login: null, active: true },
      { id: '2', emails: ['bt@example.com'], name: 'bt', login: null, active: true },
    ])
    expect(calls).toHaveLength(1)
    expect(headerOf(calls[0], 'x-api-key')).toBe('mb-key')
    expect(calls[0]?.init?.method).toBe('GET')
  })

  it('reads the plain array of older versions', async () => {
    const { fetcher } = fakeFetch({
      'https://bi.example.com/api/user/recipients': [
        [{ id: 5, email: 'bt@example.com', first_name: 'Bia', last_name: 'Teles' }],
      ],
    })
    expect(await createMetabaseReader(config, fetcher).read()).toEqual([
      { id: '5', emails: ['bt@example.com'], name: 'Bia Teles', login: null, active: true },
    ])
  })

  it('fails with the system and the status only', async () => {
    const { fetcher } = fakeFetch({
      'https://bi.example.com': [{ status: 401, body: { message: 'mb-key' } }],
    })
    await expect(createMetabaseReader(config, fetcher).read()).rejects.toThrow(
      'metabase users failed with status 401',
    )
  })

  it('turns on only with both settings', () => {
    expect(metabaseConfigOf({ METABASE_URL: 'https://bi.example.com' })).toBeNull()
    expect(metabaseConfigOf({ METABASE_URL: 'https://bi.example.com/', METABASE_API_KEY: 'k' })).toEqual({
      baseUrl: 'https://bi.example.com',
      apiKey: 'k',
      accessHeaders: {},
    })
  })
})
