import { argon2idAsync } from '@noble/hashes/argon2.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { z } from 'zod'
import { fromBase64Url, toBase64Url } from './bytes.js'

export const hkdfSha256 = (ikm: Uint8Array, info: Uint8Array, length = 32, salt?: Uint8Array): Uint8Array =>
  hkdf(sha256, ikm, salt, info, length)

export const sha256Bytes = (value: Uint8Array): Uint8Array => sha256(value)

export type Argon2idCost = { m: number; t: number; p: number }

export const PASSKEY_PIN_COST: Argon2idCost = { m: 64 * 1024, t: 3, p: 1 }
export const PHRASE_COST: Argon2idCost = { m: 128 * 1024, t: 4, p: 1 }
export const REPORTER_KEY_COST: Argon2idCost = { m: 64 * 1024, t: 3, p: 1 }

export const MIN_ARGON2_MEMORY_KIB = 8 * 1024
export const MAX_ARGON2_MEMORY_KIB = 512 * 1024
export const MAX_ARGON2_PASSES = 12
export const MAX_ARGON2_LANES = 8

export const kdfSpecSchema = z.object({
  name: z.literal('argon2id'),
  m: z.number().int().min(MIN_ARGON2_MEMORY_KIB).max(MAX_ARGON2_MEMORY_KIB),
  t: z.number().int().min(1).max(MAX_ARGON2_PASSES),
  p: z.number().int().min(1).max(MAX_ARGON2_LANES),
  salt: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
})
export type KdfSpec = z.infer<typeof kdfSpecSchema>

export const newKdfSpec = (cost: Argon2idCost, salt: Uint8Array): KdfSpec => ({
  name: 'argon2id',
  ...cost,
  salt: toBase64Url(salt),
})

export async function argon2id(
  secret: Uint8Array,
  salt: Uint8Array,
  cost: Argon2idCost,
): Promise<Uint8Array> {
  return argon2idAsync(secret, salt, {
    m: cost.m,
    t: cost.t,
    p: cost.p,
    dkLen: 32,
    maxmem: cost.m * 1024 + 1024 * 1024,
  })
}

export async function stretch(secret: Uint8Array, spec: KdfSpec): Promise<Uint8Array> {
  const parsed = kdfSpecSchema.parse(spec)
  return argon2id(secret, fromBase64Url(parsed.salt), parsed)
}
