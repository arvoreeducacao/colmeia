import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createReviewAlertsApi } from './api.js'
import { createGoogleSenderIdentity } from './identity.js'

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }
const nowMs = Date.UTC(2026, 11, 22, 12)
const sender = { email: 'reviews@company.example', clientId: 'script-client' }

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
function identityToken(claims: Record<string, unknown> = {}, key = privateKey) {
  const body = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode({
    iss: 'https://accounts.google.com',
    aud: sender.clientId,
    exp: nowMs / 1000 + 600,
    email: sender.email,
    email_verified: true,
    hd: 'company.example',
    ...claims,
  })}`
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`
}

function identityWith(respond = () => Response.json({ keys: [jwk] })) {
  const request = vi.fn(async () => respond())
  const identity = createGoogleSenderIdentity(sender, {
    fetch: request as unknown as typeof fetch,
    now: () => nowMs,
  })
  return { identity, request }
}

describe('google identity of the alert mailbox', () => {
  it('accepts the mailbox running the known script and reuses the keys', async () => {
    const { identity, request } = identityWith()
    expect(await identity(identityToken())).toBe(true)
    expect(await identity(identityToken())).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['another mailbox of the company', { email: 'someone@company.example' }],
    ['another script or app', { aud: 'another-client' }],
    ['an expired token', { exp: nowMs / 1000 - 600 }],
    ['an unverified address', { email_verified: false }],
    ['an address without the company account', { hd: undefined }],
    ['another issuer', { iss: 'https://issuer.example' }],
  ])('refuses %s', async (_, claims) => {
    expect(await identityWith().identity(identityToken(claims))).toBe(false)
  })

  it('refuses a token signed by someone else', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    expect(await identityWith().identity(identityToken({}, other))).toBe(false)
  })

  it('does not call Google for something that is not an identity token', async () => {
    const { identity, request } = identityWith()
    expect(await identity('wrong-token')).toBe(false)
    expect(request).not.toHaveBeenCalled()
  })

  it('fails instead of refusing when the Google keys are not available', async () => {
    const { identity } = identityWith(() => new Response('', { status: 503 }))
    await expect(identity(identityToken())).rejects.toThrow('503')
  })
})

describe('inbound api with the identity', () => {
  const post = (token: string, receive = vi.fn()) =>
    createReviewAlertsApi({
      service: { receive },
      inboundToken: 'test-token-with-at-least-32-characters',
      identity: identityWith().identity,
    }).request('/inbound', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{}',
    })

  it('lets the mailbox in, so an empty test request gets 400 and stores nothing', async () => {
    const receive = vi.fn()
    expect((await post(identityToken(), receive)).status).toBe(400)
    expect(receive).not.toHaveBeenCalled()
  })

  it('answers 401 to another mailbox', async () => {
    expect((await post(identityToken({ email: 'someone@company.example' }))).status).toBe(401)
  })
})
