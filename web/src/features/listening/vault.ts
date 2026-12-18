import {
  assertPhrase,
  assertPin,
  deriveRecoveryKeyPair,
  equalBytes,
  fromBase64Url,
  generateKeyPair,
  generateRecoveryCode,
  type KeyPair,
  type KeyWrap,
  newPrfSalt,
  publicKeyOf,
  rewrapKey,
  toBase64Url,
  unwrapWithPasskey,
  unwrapWithPhrase,
  wrapWithPasskey,
  wrapWithPhrase,
} from '../../../../src/e2e/index.js'
import { ensureChannelKey } from './audio.js'
import {
  completeRecovery,
  type KeyStatus,
  loadPendingGrants,
  loadRecovery,
  loadRecoveryMaterial,
  postGrants,
  postRecoveredEnvelopes,
  registerKey,
  registerRecoveryKey,
  requestRecovery,
} from './e2e-api.js'
import { type CreatedPasskey, createPasskey, readPasskeyPrf } from './passkey.js'
import { unlockSession, type VaultSession } from './vault-session.js'

export type Cost = { m: number; t: number; p: number }

export class KeyMismatchError extends Error {
  constructor() {
    super('the stored private key does not match the public key on the server')
    this.name = 'KeyMismatchError'
  }
}

export class WrongRecoveryCodeError extends Error {
  constructor() {
    super('the recovery code does not match the registered recovery key')
    this.name = 'WrongRecoveryCodeError'
  }
}

export class NoUnlockWayError extends Error {
  constructor() {
    super('there is no way to unlock this key in this browser')
    this.name = 'NoUnlockWayError'
  }
}

export type NewKey = { keyId: string; pair: KeyPair; wrap: KeyWrap }

export type DevicePasskey = CreatedPasskey & { prfSalt: string }

export async function registerDevicePasskey(person: { id: string; name: string }): Promise<DevicePasskey> {
  const prfSalt = newPrfSalt()
  const created = await createPasskey({ prfSalt, userId: person.id, userName: person.name })
  return { ...created, prfSalt }
}

export async function prepareKeyWithPin(passkey: DevicePasskey, pin: string, cost?: Cost): Promise<NewKey> {
  assertPin(pin)
  const keyId = crypto.randomUUID()
  const pair = generateKeyPair()
  const wrap = await wrapWithPasskey({
    privateKey: pair.privateKey,
    keyId,
    credentialId: passkey.credentialId,
    prfSalt: passkey.prfSalt,
    prfOutput: passkey.prfOutput,
    pin,
    cost,
  })
  return { keyId, pair, wrap }
}

export async function prepareKeyWithPhrase(phrase: string, cost?: Cost): Promise<NewKey> {
  assertPhrase(phrase)
  const keyId = crypto.randomUUID()
  const pair = generateKeyPair()
  const wrap = await wrapWithPhrase({ privateKey: pair.privateKey, keyId, phrase, cost })
  return { keyId, pair, wrap }
}

export async function registerNewKey(key: NewKey): Promise<VaultSession> {
  await registerKey({ keyId: key.keyId, publicKey: toBase64Url(key.pair.publicKey), wrap: key.wrap })
  return unlockSession(key.keyId, key.pair.privateKey)
}

export async function askForRecovery(key: NewKey, device: string): Promise<KeyStatus> {
  const status = await requestRecovery({
    keyId: key.keyId,
    publicKey: toBase64Url(key.pair.publicKey),
    wrap: key.wrap,
    device,
  })
  key.pair.privateKey.fill(0)
  return status
}

export type UnlockSecret = { pin: string } | { phrase: string }

export function unlockWayOf(status: KeyStatus): 'pin' | 'phrase' | null {
  const wraps = status.key?.wraps ?? []
  if (wraps.some((wrap) => wrap.mode === 'passkey')) return 'pin'
  return wraps.some((wrap) => wrap.mode === 'phrase') ? 'phrase' : null
}

export async function unlockKey(
  status: KeyStatus,
  secret: UnlockSecret,
  readPrf: typeof readPasskeyPrf = readPasskeyPrf,
): Promise<VaultSession> {
  const key = status.key
  if (!key) throw new NoUnlockWayError()
  let privateKey: Uint8Array
  if ('pin' in secret) {
    const wrap = key.wraps.find((item) => item.mode === 'passkey')
    if (!wrap?.credentialId || !wrap.prfSalt) throw new NoUnlockWayError()
    const { prfOutput } = await readPrf([wrap.credentialId], wrap.prfSalt)
    privateKey = await unwrapWithPasskey({ wrap, keyId: key.id, prfOutput, pin: secret.pin })
    prfOutput.fill(0)
  } else {
    const wrap = key.wraps.find((item) => item.mode === 'phrase')
    if (!wrap) throw new NoUnlockWayError()
    privateKey = await unwrapWithPhrase({ wrap, keyId: key.id, phrase: secret.phrase })
  }
  if (!equalBytes(publicKeyOf(privateKey), fromBase64Url(key.publicKey))) {
    privateKey.fill(0)
    throw new KeyMismatchError()
  }
  return unlockSession(key.id, privateKey)
}

const MAX_GRANT_ROUNDS = 10

export async function shareGrants(session: VaultSession): Promise<number> {
  let total = 0
  for (let round = 0; round < MAX_GRANT_ROUNDS; round++) {
    const pending = await loadPendingGrants()
    if (pending.grants.length === 0) break
    const grants = await Promise.all(
      pending.grants.map(async (grant) => ({
        subject: grant.subject,
        target: grant.target,
        wrapped: (
          await rewrapKey(
            grant.viewerEnvelope,
            grant.subject,
            { kind: 'recipient', id: session.keyId, privateKey: session.privateKey },
            {
              kind: grant.target.kind,
              id: grant.target.id,
              publicKey: fromBase64Url(grant.target.publicKey),
            },
          )
        ).wrapped,
      })),
    )
    const posted = await postGrants(grants)
    total += posted.created
    if (posted.created === 0) break
  }
  return total
}

export async function syncVault(session: VaultSession): Promise<number> {
  await ensureChannelKey(session).catch(() => undefined)
  return shareGrants(session)
}

export const newRecoveryCode = (): string => generateRecoveryCode()

export async function registerRecoveryCode(code: string): Promise<void> {
  const pair = deriveRecoveryKeyPair(code)
  try {
    await registerRecoveryKey(toBase64Url(pair.publicKey))
  } finally {
    pair.privateKey.fill(0)
  }
}

function pairOfCode(code: string): KeyPair {
  try {
    return deriveRecoveryKeyPair(code)
  } catch {
    throw new WrongRecoveryCodeError()
  }
}

export async function returnAccess(requestId: string, code: string) {
  const pair = pairOfCode(code)
  try {
    const recovery = await loadRecovery()
    if (!recovery.key || toBase64Url(pair.publicKey) !== recovery.key.publicKey)
      throw new WrongRecoveryCodeError()
    for (let round = 0; round < MAX_GRANT_ROUNDS * 10; round++) {
      const material = await loadRecoveryMaterial(requestId)
      if (material.items.length === 0) break
      const envelopes = await Promise.all(
        material.items.map(async (item) => ({
          subject: item.subject,
          wrapped: (
            await rewrapKey(
              item.wrapped,
              item.subject,
              { kind: 'recovery', id: material.recoveryKeyId, privateKey: pair.privateKey },
              {
                kind: 'recipient',
                id: material.request.keyId,
                publicKey: fromBase64Url(material.request.publicKey),
              },
            )
          ).wrapped,
        })),
      )
      const posted = await postRecoveredEnvelopes(requestId, envelopes)
      if (posted.created === 0) break
    }
    return await completeRecovery(requestId)
  } finally {
    pair.privateKey.fill(0)
  }
}
