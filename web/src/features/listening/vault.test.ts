import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  deriveRecoveryKeyPair,
  generateKeyPair,
  generateRecoveryCode,
  openFor,
  randomBytes,
  type SealSubject,
  sealFor,
  toBase64Url,
  UnlockError,
} from '../../../../src/e2e/index.js'
import type { KeyStatus } from './e2e-api.js'
import {
  KeyMismatchError,
  prepareKeyWithPhrase,
  prepareKeyWithPin,
  returnAccess,
  shareGrants,
  unlockKey,
  unlockWayOf,
  WrongRecoveryCodeError,
} from './vault.js'
import { getSession, IDLE_LOCK_MS, lockSession, touchSession, unlockSession } from './vault-session.js'

const cost = { m: 8 * 1024, t: 1, p: 1 }
const pin = '482913'
const prfSalt = toBase64Url(randomBytes(32))
const credentialId = toBase64Url(randomBytes(16))

const statusFor = (key: Awaited<ReturnType<typeof prepareKeyWithPin>>, publicKey?: string): KeyStatus => ({
  key: {
    id: key.keyId,
    publicKey: publicKey ?? toBase64Url(key.pair.publicKey),
    fingerprint: 'aaaa-bbbb',
    createdAt: '2026-12-18T12:00:00.000Z',
    wraps: [{ ...key.wrap, id: 'wrap-1', createdAt: '2026-12-18T12:00:00.000Z' }],
  },
  recovery: null,
  request: null,
})

afterEach(() => {
  lockSession()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the unlock session', () => {
  it('keeps the key in memory, locks after 15 minutes without use and wipes the key', () => {
    vi.useFakeTimers()
    const privateKey = randomBytes(32)
    const session = unlockSession('key-1', privateKey)
    expect(getSession()).toBe(session)
    vi.advanceTimersByTime(IDLE_LOCK_MS - 1000)
    expect(getSession()).not.toBeNull()
    vi.advanceTimersByTime(2000)
    expect(getSession()).toBeNull()
    expect(Array.from(privateKey).every((byte) => byte === 0)).toBe(true)
  })

  it('stays unlocked while the person keeps using the page', () => {
    vi.useFakeTimers()
    unlockSession('key-1', randomBytes(32))
    for (let minute = 0; minute < 40; minute++) {
      vi.advanceTimersByTime(60_000)
      touchSession()
    }
    expect(getSession()).not.toBeNull()
  })

  it('locks on demand', () => {
    unlockSession('key-1', randomBytes(32))
    lockSession()
    expect(getSession()).toBeNull()
  })
})

describe('unlocking a key', () => {
  it('opens a passkey key with the right PIN and starts the session', async () => {
    const prf = randomBytes(32)
    const key = await prepareKeyWithPin({ credentialId, prfSalt, prfOutput: prf }, pin, cost)
    const status = statusFor(key)
    expect(unlockWayOf(status)).toBe('pin')
    const session = await unlockKey(status, { pin }, async () => ({ credentialId, prfOutput: prf.slice() }))
    expect(session.keyId).toBe(key.keyId)
    expect(toBase64Url(session.privateKey)).toBe(toBase64Url(key.pair.privateKey))
    expect(getSession()).toBe(session)
  })

  it('refuses a wrong PIN and a wrong device secret', async () => {
    const prf = randomBytes(32)
    const key = await prepareKeyWithPin({ credentialId, prfSalt, prfOutput: prf }, pin, cost)
    const status = statusFor(key)
    await expect(
      unlockKey(status, { pin: '000000' }, async () => ({ credentialId, prfOutput: prf.slice() })),
    ).rejects.toBeInstanceOf(UnlockError)
    await expect(
      unlockKey(status, { pin }, async () => ({ credentialId, prfOutput: randomBytes(32) })),
    ).rejects.toBeInstanceOf(UnlockError)
    expect(getSession()).toBeNull()
  })

  it('warns when the stored private key does not match the public key the server holds', async () => {
    const prf = randomBytes(32)
    const key = await prepareKeyWithPin({ credentialId, prfSalt, prfOutput: prf }, pin, cost)
    const status = statusFor(key, toBase64Url(generateKeyPair().publicKey))
    await expect(
      unlockKey(status, { pin }, async () => ({ credentialId, prfOutput: prf.slice() })),
    ).rejects.toBeInstanceOf(KeyMismatchError)
    expect(getSession()).toBeNull()
  })

  it('opens a phrase key and reports the way to unlock', async () => {
    const phrase = 'a abelha pousou na flor azul'
    const key = await prepareKeyWithPhrase(phrase, cost)
    const status = statusFor(key)
    expect(unlockWayOf(status)).toBe('phrase')
    const session = await unlockKey(status, { phrase })
    expect(session.keyId).toBe(key.keyId)
    lockSession()
    await expect(
      unlockKey(status, { phrase: 'outra frase qualquer com cinco palavras' }),
    ).rejects.toBeInstanceOf(UnlockError)
  })

  it('rejects a PIN shorter than six characters before touching the key', async () => {
    await expect(
      prepareKeyWithPin({ credentialId, prfSalt, prfOutput: randomBytes(32) }, '123', cost),
    ).rejects.toThrow()
  })
})

type Call = { method: string; path: string; body: unknown }

function stubApi(routes: Record<string, (body: unknown) => unknown>) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const path = url.replace('/api/listening', '')
    calls.push({ method, path, body })
    const handler = routes[`${method} ${path}`]
    if (!handler) return new Response('{}', { status: 404 })
    return new Response(JSON.stringify(handler(body)), { status: 200 })
  })
  return calls
}

const subject: SealSubject = { kind: 'report', id: 'report-1', field: 'content' }

describe('sharing grants on unlock', () => {
  it('re-wraps what the unlocked key can open for each pending target and posts it', async () => {
    const me = generateKeyPair()
    const newcomer = generateKeyPair()
    const sealed = await sealFor('relato', subject, [
      { kind: 'recipient', id: 'my-key', publicKey: me.publicKey },
    ])
    const viewerEnvelope = sealed.envelopes[0]?.wrapped as string
    let rounds = 0
    const calls = stubApi({
      'GET /grants/pending': () =>
        rounds++ === 0
          ? {
              keyId: 'my-key',
              grants: [
                {
                  subject,
                  viewerEnvelope,
                  target: { kind: 'recipient', id: 'new-key', publicKey: toBase64Url(newcomer.publicKey) },
                },
              ],
            }
          : { keyId: 'my-key', grants: [] },
      'POST /grants': () => ({ created: 1, skipped: 0 }),
    })
    const created = await shareGrants({ keyId: 'my-key', privateKey: me.privateKey })
    expect(created).toBe(1)
    const posted = calls.find((call) => call.method === 'POST')?.body as {
      grants: { subject: SealSubject; target: { id: string }; wrapped: string }[]
    }
    expect(posted.grants).toHaveLength(1)
    const wrapped = posted.grants[0]?.wrapped as string
    expect(
      await openFor(
        sealed.ciphertext,
        wrapped,
        subject,
        { kind: 'recipient', id: 'new-key' },
        newcomer.privateKey,
      ),
    ).toBe('relato')
  })

  it('stops when the server creates nothing, so a stuck grant never loops', async () => {
    const me = generateKeyPair()
    const sealed = await sealFor('x', subject, [{ kind: 'recipient', id: 'my-key', publicKey: me.publicKey }])
    const calls = stubApi({
      'GET /grants/pending': () => ({
        keyId: 'my-key',
        grants: [
          {
            subject,
            viewerEnvelope: sealed.envelopes[0]?.wrapped,
            target: { kind: 'recipient', id: 'other', publicKey: toBase64Url(generateKeyPair().publicKey) },
          },
        ],
      }),
      'POST /grants': () => ({ created: 0, skipped: 1 }),
    })
    expect(await shareGrants({ keyId: 'my-key', privateKey: me.privateKey })).toBe(0)
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })
})

describe('returning access with the recovery code', () => {
  const requestId = 'request-1'

  async function scenario(registeredCode: string) {
    const recoveryPair = deriveRecoveryKeyPair(registeredCode)
    const lost = generateKeyPair()
    const sealed = await sealFor('relato antigo', subject, [
      { kind: 'recovery', id: 'recovery-key', publicKey: recoveryPair.publicKey },
    ])
    let given = 0
    const calls = stubApi({
      'GET /recovery': () => ({
        holder: { id: 'holder', name: 'Lia' },
        canManage: false,
        isHolder: true,
        key: {
          id: 'recovery-key',
          publicKey: toBase64Url(recoveryPair.publicKey),
          fingerprint: 'a',
          uses: 0,
          createdAt: '2026-12-18T12:00:00.000Z',
        },
        requests: [],
      }),
      [`GET /recovery/requests/${requestId}/material`]: () => ({
        request: {
          id: requestId,
          person: { id: 'p', name: 'Renato' },
          keyId: 'lost-key',
          publicKey: toBase64Url(lost.publicKey),
          fingerprint: 'f',
        },
        recoveryKeyId: 'recovery-key',
        items: given === 0 ? [{ subject, wrapped: sealed.envelopes[0]?.wrapped }] : [],
      }),
      [`POST /recovery/requests/${requestId}/envelopes`]: () => {
        given++
        return { created: 1 }
      },
      [`POST /recovery/requests/${requestId}/complete`]: () => ({
        holder: null,
        canManage: false,
        isHolder: true,
        key: null,
        requests: [],
      }),
    })
    return { calls, lost, sealed }
  }

  it('opens the recovery envelopes with the code, re-wraps them for the new key and completes', async () => {
    const code = generateRecoveryCode()
    const { calls, lost, sealed } = await scenario(code)
    await returnAccess(requestId, code.toLowerCase().replaceAll('-', ' '))
    const posted = calls.find((call) => call.path.endsWith('/envelopes'))?.body as {
      envelopes: { subject: SealSubject; wrapped: string }[]
    }
    expect(posted.envelopes).toHaveLength(1)
    expect(
      await openFor(
        sealed.ciphertext,
        posted.envelopes[0]?.wrapped as string,
        subject,
        { kind: 'recipient', id: 'lost-key' },
        lost.privateKey,
      ),
    ).toBe('relato antigo')
    expect(calls.at(-1)?.path).toBe(`/recovery/requests/${requestId}/complete`)
  })

  it('refuses a code that is not the registered one without sending anything', async () => {
    const { calls } = await scenario(generateRecoveryCode())
    await expect(returnAccess(requestId, generateRecoveryCode())).rejects.toBeInstanceOf(
      WrongRecoveryCodeError,
    )
    await expect(returnAccess(requestId, 'curto')).rejects.toBeInstanceOf(WrongRecoveryCodeError)
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
  })
})

beforeEach(() => {
  lockSession()
})
