import { Aes256Gcm, CipherSuite, HkdfSha256 } from '@hpke/core'
import { DhkemX25519HkdfSha256 } from '@hpke/dhkem-x25519'
import { z } from 'zod'
import {
  arrayBufferOf,
  concatBytes,
  fromBase64Url,
  fromUtf8,
  randomBytes,
  toBase64Url,
  utf8,
} from './bytes.js'
import { assertPublicKey, KEY_LENGTH } from './keys.js'

export const subjectKinds = ['report', 'message', 'case', 'channel', 'audio'] as const
export type SubjectKind = (typeof subjectKinds)[number]

export const holderKinds = ['recipient', 'recovery', 'reporter', 'channel'] as const
export type HolderKind = (typeof holderKinds)[number]

export type SealSubject = { kind: SubjectKind; id: string; field: string }
export type HolderRef = { kind: HolderKind; id: string }
export type HolderKey = HolderRef & { publicKey: Uint8Array }
export type Envelope = { holderKind: HolderKind; holderId: string; wrapped: string }

export const SEALED_PREFIX = 'e2e1.'
export const CONTENT_KEY_LENGTH = 32
const IV_LENGTH = 12
const TAG_LENGTH = 16
const SAFE_PART = /^[A-Za-z0-9_-]{1,64}$/

export const subjectSchema = z.object({
  kind: z.enum(subjectKinds),
  id: z.string().regex(SAFE_PART),
  field: z.string().regex(SAFE_PART),
})

export const envelopeSchema = z.object({
  holderKind: z.enum(holderKinds),
  holderId: z.string().regex(SAFE_PART),
  wrapped: z.string().regex(/^[A-Za-z0-9_-]{16,512}$/),
})

export const isSealedText = (value: string | null | undefined): value is string =>
  typeof value === 'string' && value.startsWith(SEALED_PREFIX)

function checked(part: string): string {
  if (!SAFE_PART.test(part)) throw new Error('an identifier has characters that are not allowed')
  return part
}

export const subjectAad = (subject: SealSubject): Uint8Array =>
  utf8(`colmeia:seal:v1:${subject.kind}:${checked(subject.id)}:${checked(subject.field)}`)

export const envelopeInfo = (subject: SealSubject, holder: HolderRef): Uint8Array =>
  utf8(
    `colmeia:envelope:v1:${subject.kind}:${checked(subject.id)}:${checked(subject.field)}:${holder.kind}:${checked(holder.id)}`,
  )

const suite = () =>
  new CipherSuite({ kem: new DhkemX25519HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() })

const aesKey = (key: Uint8Array, usage: 'encrypt' | 'decrypt') =>
  globalThis.crypto.subtle.importKey('raw', arrayBufferOf(key), 'AES-GCM', false, [usage])

export async function aesGcmEncrypt(
  key: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array,
): Promise<Uint8Array> {
  if (key.length !== CONTENT_KEY_LENGTH) throw new Error('an AES-256 key has 32 bytes')
  const iv = randomBytes(IV_LENGTH)
  const sealed = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: arrayBufferOf(iv), additionalData: arrayBufferOf(aad), tagLength: TAG_LENGTH * 8 },
    await aesKey(key, 'encrypt'),
    arrayBufferOf(plaintext),
  )
  return concatBytes(iv, new Uint8Array(sealed))
}

export async function aesGcmDecrypt(
  key: Uint8Array,
  sealed: Uint8Array,
  aad: Uint8Array,
): Promise<Uint8Array> {
  if (key.length !== CONTENT_KEY_LENGTH) throw new Error('an AES-256 key has 32 bytes')
  if (sealed.length < IV_LENGTH + TAG_LENGTH) throw new Error('the sealed value is too short')
  const opened = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: arrayBufferOf(sealed.slice(0, IV_LENGTH)),
      additionalData: arrayBufferOf(aad),
      tagLength: TAG_LENGTH * 8,
    },
    await aesKey(key, 'decrypt'),
    arrayBufferOf(sealed.slice(IV_LENGTH)),
  )
  return new Uint8Array(opened)
}

export const newContentKey = (): Uint8Array => randomBytes(CONTENT_KEY_LENGTH)

export async function sealContent(
  plaintext: string | Uint8Array,
  subject: SealSubject,
  contentKey: Uint8Array = newContentKey(),
): Promise<{ contentKey: Uint8Array; ciphertext: string }> {
  const bytes = typeof plaintext === 'string' ? utf8(plaintext) : plaintext
  const sealed = await aesGcmEncrypt(contentKey, bytes, subjectAad(subject))
  return { contentKey, ciphertext: SEALED_PREFIX + toBase64Url(sealed) }
}

export async function openContent(
  ciphertext: string,
  contentKey: Uint8Array,
  subject: SealSubject,
): Promise<Uint8Array> {
  if (!isSealedText(ciphertext)) throw new Error('the value is not end to end sealed')
  return aesGcmDecrypt(contentKey, fromBase64Url(ciphertext.slice(SEALED_PREFIX.length)), subjectAad(subject))
}

export async function openText(
  ciphertext: string,
  contentKey: Uint8Array,
  subject: SealSubject,
): Promise<string> {
  return fromUtf8(await openContent(ciphertext, contentKey, subject))
}

export async function wrapContentKey(
  contentKey: Uint8Array,
  subject: SealSubject,
  holder: HolderKey,
): Promise<string> {
  assertPublicKey(holder.publicKey)
  if (contentKey.length !== CONTENT_KEY_LENGTH) throw new Error('a content key has 32 bytes')
  const hpke = suite()
  const recipientPublicKey = await hpke.kem.deserializePublicKey(arrayBufferOf(holder.publicKey))
  const sender = await hpke.createSenderContext({
    recipientPublicKey,
    info: arrayBufferOf(envelopeInfo(subject, holder)),
  })
  const sealed = await sender.seal(arrayBufferOf(contentKey), arrayBufferOf(subjectAad(subject)))
  return toBase64Url(concatBytes(new Uint8Array(sender.enc), new Uint8Array(sealed)))
}

export async function unwrapContentKey(
  wrapped: string,
  subject: SealSubject,
  holder: HolderRef,
  privateKey: Uint8Array,
): Promise<Uint8Array> {
  if (privateKey.length !== KEY_LENGTH) throw new Error('a private key has 32 bytes')
  const bytes = fromBase64Url(wrapped)
  if (bytes.length !== KEY_LENGTH + CONTENT_KEY_LENGTH + TAG_LENGTH)
    throw new Error('the envelope has a wrong size')
  const hpke = suite()
  const recipientKey = await hpke.kem.deserializePrivateKey(arrayBufferOf(privateKey))
  const recipient = await hpke.createRecipientContext({
    recipientKey,
    enc: arrayBufferOf(bytes.slice(0, KEY_LENGTH)),
    info: arrayBufferOf(envelopeInfo(subject, holder)),
  })
  const opened = await recipient.open(
    arrayBufferOf(bytes.slice(KEY_LENGTH)),
    arrayBufferOf(subjectAad(subject)),
  )
  return new Uint8Array(opened)
}

export type SealedValue = { ciphertext: string; envelopes: Envelope[] }

export async function sealFor(
  plaintext: string | Uint8Array,
  subject: SealSubject,
  holders: readonly HolderKey[],
): Promise<SealedValue> {
  if (holders.length === 0) throw new Error('a sealed value needs at least one holder')
  const { contentKey, ciphertext } = await sealContent(plaintext, subject)
  try {
    const envelopes = await Promise.all(
      holders.map(async (holder) => ({
        holderKind: holder.kind,
        holderId: holder.id,
        wrapped: await wrapContentKey(contentKey, subject, holder),
      })),
    )
    return { ciphertext, envelopes }
  } finally {
    contentKey.fill(0)
  }
}

export async function openFor(
  ciphertext: string,
  wrapped: string,
  subject: SealSubject,
  holder: HolderRef,
  privateKey: Uint8Array,
): Promise<string> {
  const contentKey = await unwrapContentKey(wrapped, subject, holder, privateKey)
  try {
    return await openText(ciphertext, contentKey, subject)
  } finally {
    contentKey.fill(0)
  }
}

export async function rewrapKey(
  wrapped: string,
  subject: SealSubject,
  from: HolderRef & { privateKey: Uint8Array },
  to: HolderKey,
): Promise<Envelope> {
  const contentKey = await unwrapContentKey(wrapped, subject, from, from.privateKey)
  try {
    return { holderKind: to.kind, holderId: to.id, wrapped: await wrapContentKey(contentKey, subject, to) }
  } finally {
    contentKey.fill(0)
  }
}
