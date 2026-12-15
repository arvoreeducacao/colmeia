import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { SealedTier } from '../core/types.js'
import type { DataKey, KeyProvider } from './keys.js'

const VERSION = 1
const IV_BYTES = 12
const TAG_BYTES = 16

export type FieldCipherOptions = {
  now?: () => number
  keyLifetimeMs?: number
  maxUsesPerKey?: number
  maxCachedKeys?: number
}

type ActiveKey = { key: Promise<DataKey>; createdAt: number; uses: number }
type CachedKey = { key: Promise<Buffer>; at: number }

export type Envelope = { keyId: string; encryptedKey: Buffer; iv: Buffer; tag: Buffer; ciphertext: Buffer }

function u16(value: number): Buffer {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16BE(value)
  return buffer
}

export function encodeEnvelope(envelope: Envelope): Buffer {
  const keyId = Buffer.from(envelope.keyId, 'utf8')
  return Buffer.concat([
    Buffer.from([VERSION]),
    u16(keyId.length),
    keyId,
    u16(envelope.encryptedKey.length),
    envelope.encryptedKey,
    envelope.iv,
    envelope.tag,
    envelope.ciphertext,
  ])
}

export function decodeEnvelope(sealed: Buffer): Envelope {
  if (sealed[0] !== VERSION) throw new Error('unknown sealed value version')
  let offset = 1
  const take = (length: number) => {
    if (offset + length > sealed.length) throw new Error('truncated sealed value')
    const part = sealed.subarray(offset, offset + length)
    offset += length
    return part
  }
  const keyId = take(take(2).readUInt16BE()).toString('utf8')
  const encryptedKey = take(take(2).readUInt16BE())
  const iv = take(IV_BYTES)
  const tag = take(TAG_BYTES)
  return { keyId, encryptedKey, iv, tag, ciphertext: sealed.subarray(offset) }
}

const additionalData = (tier: SealedTier, context: string) =>
  Buffer.from(`enxame:v${VERSION}:${tier}:${context}`)

export class FieldCipher {
  private readonly now: () => number
  private readonly keyLifetimeMs: number
  private readonly maxUsesPerKey: number
  private readonly maxCachedKeys: number
  private readonly active = new Map<SealedTier, ActiveKey>()
  private readonly opened = new Map<string, CachedKey>()

  constructor(
    private readonly keys: KeyProvider,
    options: FieldCipherOptions = {},
  ) {
    this.now = options.now ?? Date.now
    this.keyLifetimeMs = options.keyLifetimeMs ?? 5 * 60_000
    this.maxUsesPerKey = options.maxUsesPerKey ?? 10_000
    this.maxCachedKeys = options.maxCachedKeys ?? 500
  }

  async seal(tier: SealedTier, context: string, plaintext: string): Promise<Buffer> {
    const dataKey = await this.encryptionKey(tier)
    const iv = randomBytes(IV_BYTES)
    const cipher = createCipheriv('aes-256-gcm', dataKey.plaintext, iv)
    cipher.setAAD(additionalData(tier, context))
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    return encodeEnvelope({
      keyId: dataKey.keyId,
      encryptedKey: dataKey.encrypted,
      iv,
      tag: cipher.getAuthTag(),
      ciphertext,
    })
  }

  async open(tier: SealedTier, context: string, sealed: Buffer): Promise<string> {
    const envelope = decodeEnvelope(sealed)
    const key = await this.decryptionKey(tier, envelope)
    const decipher = createDecipheriv('aes-256-gcm', key, envelope.iv)
    decipher.setAAD(additionalData(tier, context))
    decipher.setAuthTag(envelope.tag)
    return Buffer.concat([decipher.update(envelope.ciphertext), decipher.final()]).toString('utf8')
  }

  private async encryptionKey(tier: SealedTier): Promise<DataKey> {
    const current = this.active.get(tier)
    const fresh =
      current && current.uses < this.maxUsesPerKey && this.now() - current.createdAt < this.keyLifetimeMs
    if (current && fresh) {
      current.uses += 1
      return current.key
    }
    const key = this.keys.generateDataKey(tier)
    const entry: ActiveKey = { key, createdAt: this.now(), uses: 1 }
    this.active.set(tier, entry)
    key.catch(() => {
      if (this.active.get(tier) === entry) this.active.delete(tier)
    })
    return key
  }

  private async decryptionKey(tier: SealedTier, envelope: Envelope): Promise<Buffer> {
    const cacheKey = `${tier}:${envelope.keyId}:${envelope.encryptedKey.toString('base64')}`
    const cached = this.opened.get(cacheKey)
    if (cached && this.now() - cached.at < this.keyLifetimeMs) return cached.key
    if (cached) this.opened.delete(cacheKey)
    const key = this.keys.decryptDataKey(tier, envelope.keyId, envelope.encryptedKey)
    const entry: CachedKey = { key, at: this.now() }
    this.opened.set(cacheKey, entry)
    key.catch(() => {
      if (this.opened.get(cacheKey) === entry) this.opened.delete(cacheKey)
    })
    while (this.opened.size > this.maxCachedKeys) {
      const oldest = this.opened.keys().next().value
      if (oldest === undefined) break
      this.opened.delete(oldest)
    }
    return key
  }
}
