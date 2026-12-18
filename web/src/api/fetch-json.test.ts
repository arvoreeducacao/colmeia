import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ApiError, fetchJson, fetchJsonOr } from './fetch-json.js'

const schema = z.object({ name: z.string() })

function fakeFetch(status: number, body: unknown): typeof fetch {
  return async () => new Response(JSON.stringify(body), { status })
}

describe('fetchJson', () => {
  it('parses the body with the schema', async () => {
    await expect(fetchJson('/api/x', schema, {}, fakeFetch(200, { name: 'Ana', extra: 1 }))).resolves.toEqual(
      {
        name: 'Ana',
      },
    )
  })

  it('throws an ApiError with the status when the response fails', async () => {
    const error = await fetchJson('/api/x', schema, {}, fakeFetch(403, {})).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(403)
  })

  it('keeps the error code the server sent, and none when the body has no code', async () => {
    const coded = await fetchJson('/api/x', schema, {}, fakeFetch(403, { error: 'passkey_required' })).catch(
      (caught: unknown) => caught,
    )
    expect((coded as ApiError).code).toBe('passkey_required')
    const bare = await fetchJson('/api/x', schema, {}, fakeFetch(500, 'oops')).catch(
      (caught: unknown) => caught,
    )
    expect((bare as ApiError).code).toBeNull()
  })

  it('rejects a body that does not match the schema', async () => {
    await expect(fetchJson('/api/x', schema, {}, fakeFetch(200, { name: 3 }))).rejects.toThrow()
  })
})

describe('fetchJsonOr', () => {
  const fallback = () => ({ name: 'Exemplo' })

  it('prefers the server answer', async () => {
    await expect(
      fetchJsonOr('/api/x', schema, { fallback, fetcher: fakeFetch(200, { name: 'Ana' }) }),
    ).resolves.toEqual({
      name: 'Ana',
    })
  })

  it('falls back when the server is not there', async () => {
    await expect(fetchJsonOr('/api/x', schema, { fallback, fetcher: fakeFetch(502, {}) })).resolves.toEqual({
      name: 'Exemplo',
    })
  })

  it('never hides a signed-out viewer behind the fallback', async () => {
    await expect(
      fetchJsonOr('/api/x', schema, { fallback, fetcher: fakeFetch(401, {}) }),
    ).rejects.toBeInstanceOf(ApiError)
  })

  it('fails without a fallback', async () => {
    await expect(fetchJsonOr('/api/x', schema, { fetcher: fakeFetch(502, {}) })).rejects.toBeInstanceOf(
      ApiError,
    )
  })
})
