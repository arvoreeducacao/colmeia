import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ApiError, fetchJson } from './fetch-json.js'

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

  it('rejects a body that does not match the schema', async () => {
    await expect(fetchJson('/api/x', schema, {}, fakeFetch(200, { name: 3 }))).rejects.toThrow()
  })
})
