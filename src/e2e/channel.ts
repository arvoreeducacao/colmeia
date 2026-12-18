import { z } from 'zod'
import { fromBase64Url } from './bytes.js'
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  newContentKey,
  type SealSubject,
  subjectAad,
  unwrapContentKey,
  wrapContentKey,
} from './envelope.js'
import { KEY_LENGTH } from './keys.js'

export const CHANNEL_FIELD = 'private'
export const AUDIO_FIELD = 'content'
export const AUDIO_SUITE = 'HPKE-Base-X25519-HKDF-SHA256-AES-256-GCM'
export const MAX_AUDIO_BYTES = 512 * 1024 * 1024
export const MIN_AUDIO_BYTES = 12 + 16 + 1

export const channelSubject = (keyId: string): SealSubject => ({
  kind: 'channel',
  id: keyId,
  field: CHANNEL_FIELD,
})

export const audioSubject = (audioId: string): SealSubject => ({
  kind: 'audio',
  id: audioId,
  field: AUDIO_FIELD,
})

export const channelSuite = {
  id: AUDIO_SUITE,
  kem: 'DHKEM(X25519, HKDF-SHA256)',
  kdf: 'HKDF-SHA256',
  aead: 'AES-256-GCM',
  mode: 'base',
  envelope: 'base64url(enc[32] || sealedContentKey[48])',
  audio: 'iv[12] || ciphertext || tag[16]',
  info: 'colmeia:envelope:v1:audio:<audioId>:content:channel:<keyId>',
  aad: 'colmeia:seal:v1:audio:<audioId>:content',
} as const

export const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/)

export const audioContentType = z.string().regex(/^(audio|video)\/[A-Za-z0-9][A-Za-z0-9.+-]{0,63}$/)

export type ChannelPublicKey = { keyId: string; publicKey: Uint8Array }

export async function sealAudio(
  audio: Uint8Array,
  audioId: string,
  channel: ChannelPublicKey,
): Promise<{ ciphertext: Uint8Array; envelope: string }> {
  if (audio.length === 0) throw new Error('the audio is empty')
  const subject = audioSubject(audioId)
  const contentKey = newContentKey()
  try {
    const ciphertext = await aesGcmEncrypt(contentKey, audio, subjectAad(subject))
    const envelope = await wrapContentKey(contentKey, subject, {
      kind: 'channel',
      id: channel.keyId,
      publicKey: channel.publicKey,
    })
    return { ciphertext, envelope }
  } finally {
    contentKey.fill(0)
  }
}

export async function openAudioContentKey(
  envelope: string,
  audioId: string,
  channel: { keyId: string; privateKey: Uint8Array },
): Promise<Uint8Array> {
  return unwrapContentKey(
    envelope,
    audioSubject(audioId),
    { kind: 'channel', id: channel.keyId },
    channel.privateKey,
  )
}

export async function openAudio(
  ciphertext: Uint8Array,
  contentKey: Uint8Array,
  audioId: string,
): Promise<Uint8Array> {
  return aesGcmDecrypt(contentKey, ciphertext, subjectAad(audioSubject(audioId)))
}

export const channelPublicKeyBytes = (publicKey: string): Uint8Array => {
  const bytes = fromBase64Url(publicKey)
  if (bytes.length !== KEY_LENGTH) throw new Error('a public key has 32 bytes')
  return bytes
}
