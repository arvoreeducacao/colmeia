import { describe, expect, it } from 'vitest'
import { arvoreConfigOf, createArvoreReader } from './arvore.js'
import { fakeFetch, headerOf } from './fake-fetch.js'

const config = { baseUrl: 'https://platform.example.com/api', apiKey: 'key-1' }

describe('arvore reader', () => {
  it('reads the admins with the service key, read only', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://platform.example.com/api/internal/colmeia/admins': [
        {
          admins: [
            { userId: 12, email: 'ana@example.com', name: 'Ana Prado' },
            { userId: 34, email: 'bt@example.com', name: null },
          ],
        },
      ],
    })
    expect(await createArvoreReader(config, fetcher).read()).toEqual([
      { id: '12', emails: ['ana@example.com'], name: 'Ana Prado', login: null, active: true },
      { id: '34', emails: ['bt@example.com'], name: null, login: null, active: true },
    ])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.init?.method).toBe('GET')
    expect(calls[0]?.init?.redirect).toBe('manual')
    expect(headerOf(calls[0], 'x-api-key')).toBe('key-1')
  })

  it('fails with the system and the status only', async () => {
    const { fetcher } = fakeFetch({
      'https://platform.example.com': [{ status: 403, body: { secret: 'key-1' } }],
    })
    const failure = await createArvoreReader(config, fetcher)
      .read()
      .catch((error: Error) => error)
    expect((failure as Error).message).toBe('arvore admins failed with status 403')
  })

  it('treats a redirect as a failure', async () => {
    const { fetcher } = fakeFetch({
      'https://platform.example.com': [
        { status: 302, headers: { location: 'https://elsewhere.example.com' } },
      ],
    })
    await expect(createArvoreReader(config, fetcher).read()).rejects.toThrow(
      'arvore admins failed with status 302',
    )
  })

  it('turns on only with both settings and an https address', () => {
    expect(arvoreConfigOf({ ARVORE_API_URL: 'https://platform.example.com/api/' })).toBeNull()
    expect(arvoreConfigOf({ ARVORE_API_KEY: 'k' })).toBeNull()
    expect(
      arvoreConfigOf({ ARVORE_API_URL: 'https://platform.example.com/api/', ARVORE_API_KEY: 'k' }),
    ).toEqual({
      baseUrl: 'https://platform.example.com/api',
      apiKey: 'k',
    })
    expect(() =>
      arvoreConfigOf({ ARVORE_API_URL: 'http://platform.example.com', ARVORE_API_KEY: 'k' }),
    ).toThrow('https')
  })
})
