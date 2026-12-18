import { z } from 'zod'
import { concatBytes, fromBase64Url, randomBytes, toBase64Url, utf8 } from './bytes.js'
import { aesGcmDecrypt, aesGcmEncrypt } from './envelope.js'
import {
  hkdfSha256,
  type KdfSpec,
  kdfSpecSchema,
  newKdfSpec,
  PASSKEY_PIN_COST,
  PHRASE_COST,
  stretch,
} from './kdf.js'
import { assertPublicKey, KEY_LENGTH, publicKeyOf } from './keys.js'

export const wrapModes = ['passkey', 'phrase'] as const
export type WrapMode = (typeof wrapModes)[number]

export const MIN_PIN_LENGTH = 6
export const MIN_PHRASE_WORDS = 5
export const MIN_PHRASE_LENGTH = 24
export const PRF_OUTPUT_LENGTH = 32
export const PRF_SALT_LENGTH = 32
export const KEK_INFO = 'colmeia-listening-key-v1'

export const keyWrapSchema = z
  .object({
    mode: z.enum(wrapModes),
    credentialId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,1024}$/)
      .nullable(),
    prfSalt: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .nullable(),
    kdf: kdfSpecSchema,
    wrapped: z.string().regex(/^[A-Za-z0-9_-]{40,512}$/),
  })
  .refine((wrap) => (wrap.mode === 'passkey') === (wrap.credentialId !== null && wrap.prfSalt !== null), {
    message: 'only a passkey wrap has a credential and a salt',
  })
export type KeyWrap = z.infer<typeof keyWrapSchema>

export class UnlockError extends Error {
  constructor() {
    super('the key could not be unlocked')
    this.name = 'UnlockError'
  }
}

export const newPrfSalt = (): string => toBase64Url(randomBytes(PRF_SALT_LENGTH))

export const normalizePin = (pin: string): string => pin.normalize('NFKC')

export function assertPin(pin: string): void {
  if (Array.from(normalizePin(pin)).length < MIN_PIN_LENGTH)
    throw new Error(`the PIN needs at least ${MIN_PIN_LENGTH} characters`)
}

export const normalizePhrase = (phrase: string): string =>
  phrase.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')

export function assertPhrase(phrase: string): void {
  const normalized = normalizePhrase(phrase)
  const words = normalized === '' ? 0 : normalized.split(' ').length
  if (words < MIN_PHRASE_WORDS && Array.from(normalized).length < MIN_PHRASE_LENGTH)
    throw new Error(`the phrase needs at least ${MIN_PHRASE_WORDS} words or ${MIN_PHRASE_LENGTH} characters`)
}

const wrapAad = (keyId: string, mode: WrapMode, credentialId: string | null): Uint8Array =>
  utf8(`colmeia:key-wrap:v1:${keyId}:${mode}:${credentialId ?? ''}`)

function assertPrf(prfOutput: Uint8Array): void {
  if (prfOutput.length !== PRF_OUTPUT_LENGTH) throw new Error('the passkey returned an unexpected secret')
}

async function passkeyKek(prfOutput: Uint8Array, pin: string, spec: KdfSpec): Promise<Uint8Array> {
  assertPrf(prfOutput)
  const stretched = await stretch(utf8(normalizePin(pin)), spec)
  return hkdfSha256(concatBytes(prfOutput, stretched), utf8(KEK_INFO))
}

const phraseKek = (phrase: string, spec: KdfSpec): Promise<Uint8Array> =>
  stretch(utf8(normalizePhrase(phrase)), spec)

export type PasskeyWrapInput = {
  privateKey: Uint8Array
  keyId: string
  credentialId: string
  prfSalt: string
  prfOutput: Uint8Array
  pin: string
  cost?: { m: number; t: number; p: number }
}

export async function wrapWithPasskey(input: PasskeyWrapInput): Promise<KeyWrap> {
  assertPin(input.pin)
  if (input.privateKey.length !== KEY_LENGTH) throw new Error('a private key has 32 bytes')
  const kdf = newKdfSpec(input.cost ?? PASSKEY_PIN_COST, randomBytes(16))
  const kek = await passkeyKek(input.prfOutput, input.pin, kdf)
  try {
    const sealed = await aesGcmEncrypt(
      kek,
      input.privateKey,
      wrapAad(input.keyId, 'passkey', input.credentialId),
    )
    return keyWrapSchema.parse({
      mode: 'passkey',
      credentialId: input.credentialId,
      prfSalt: input.prfSalt,
      kdf,
      wrapped: toBase64Url(sealed),
    })
  } finally {
    kek.fill(0)
  }
}

export async function wrapWithPhrase(input: {
  privateKey: Uint8Array
  keyId: string
  phrase: string
  cost?: { m: number; t: number; p: number }
}): Promise<KeyWrap> {
  assertPhrase(input.phrase)
  if (input.privateKey.length !== KEY_LENGTH) throw new Error('a private key has 32 bytes')
  const kdf = newKdfSpec(input.cost ?? PHRASE_COST, randomBytes(16))
  const kek = await phraseKek(input.phrase, kdf)
  try {
    const sealed = await aesGcmEncrypt(kek, input.privateKey, wrapAad(input.keyId, 'phrase', null))
    return keyWrapSchema.parse({
      mode: 'phrase',
      credentialId: null,
      prfSalt: null,
      kdf,
      wrapped: toBase64Url(sealed),
    })
  } finally {
    kek.fill(0)
  }
}

async function openWrap(
  wrap: KeyWrap,
  keyId: string,
  kek: Uint8Array,
  publicKey?: Uint8Array,
): Promise<Uint8Array> {
  try {
    const privateKey = await aesGcmDecrypt(
      kek,
      fromBase64Url(wrap.wrapped),
      wrapAad(keyId, wrap.mode, wrap.credentialId),
    )
    if (privateKey.length !== KEY_LENGTH) throw new UnlockError()
    if (publicKey) {
      assertPublicKey(publicKey)
      const derived = publicKeyOf(privateKey)
      if (derived.length !== publicKey.length || derived.some((byte, index) => byte !== publicKey[index]))
        throw new UnlockError()
    }
    return privateKey
  } catch {
    throw new UnlockError()
  } finally {
    kek.fill(0)
  }
}

export async function unwrapWithPasskey(input: {
  wrap: KeyWrap
  keyId: string
  prfOutput: Uint8Array
  pin: string
  publicKey?: Uint8Array
}): Promise<Uint8Array> {
  const wrap = keyWrapSchema.parse(input.wrap)
  if (wrap.mode !== 'passkey') throw new Error('this wrap is not a passkey wrap')
  const kek = await passkeyKek(input.prfOutput, input.pin, wrap.kdf)
  return openWrap(wrap, input.keyId, kek, input.publicKey)
}

export async function unwrapWithPhrase(input: {
  wrap: KeyWrap
  keyId: string
  phrase: string
  publicKey?: Uint8Array
}): Promise<Uint8Array> {
  const wrap = keyWrapSchema.parse(input.wrap)
  if (wrap.mode !== 'phrase') throw new Error('this wrap is not a phrase wrap')
  const kek = await phraseKek(input.phrase, wrap.kdf)
  return openWrap(wrap, input.keyId, kek, input.publicKey)
}
