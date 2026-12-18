import { describe, expect, it } from 'vitest'
import { generateKeyPair, toBase64Url, wrapWithPhrase } from '../../../../src/e2e/index.js'
import { ListeningRequestError } from './api.js'
import { loadKeyStatus, loadPendingGrants, registerKey, sendSealedReply } from './e2e-api.js'

const reply = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('the sealed listening api client', () => {
  it('reads a key status and a pending grant list', async () => {
    const status = await loadKeyStatus(reply({ key: null, recovery: null, request: null }))
    expect(status.key).toBeNull()
    const grants = await loadPendingGrants(reply({ keyId: null, grants: [] }))
    expect(grants.grants).toEqual([])
  })

  it('sends the key with its wrap as JSON and reads the error code of a refusal', async () => {
    const pair = generateKeyPair()
    const keyId = '11111111-1111-4111-8111-111111111111'
    const wrap = await wrapWithPhrase({
      privateKey: pair.privateKey,
      keyId,
      phrase: 'um dois tres quatro cinco',
      cost: { m: 8 * 1024, t: 1, p: 1 },
    })
    const calls: { url: string; init: RequestInit }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ error: 'invalid_state' }), { status: 409 })
    }) as unknown as typeof fetch
    const error = await registerKey({ keyId, publicKey: toBase64Url(pair.publicKey), wrap }, fetcher).catch(
      (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(ListeningRequestError)
    expect(error).toMatchObject({ status: 409, code: 'invalid_state' })
    expect(calls[0]?.url).toBe('/api/listening/keys/me')
    expect(calls[0]?.init.method).toBe('PUT')
    expect(JSON.parse(calls[0]?.init.body as string)).toMatchObject({ keyId, wrap: { mode: 'phrase' } })
  })

  it('posts a sealed reply to the report', async () => {
    const seen: string[] = []
    const fetcher = (async (url: string) => {
      seen.push(url)
      return new Response('{}', { status: 201 })
    }) as unknown as typeof fetch
    await sendSealedReply('r 1', { id: 'm1', sealed: 'e2e1.x', envelopes: [] }, fetcher)
    expect(seen).toEqual(['/api/listening/reports/r%201/messages'])
  })
})
