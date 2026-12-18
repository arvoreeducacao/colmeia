import { x25519 } from '@noble/curves/ed25519.js'
import { randomBytes, toBase64Url, utf8 } from './bytes.js'
import { sha256Bytes } from './kdf.js'

export type KeyPair = { privateKey: Uint8Array; publicKey: Uint8Array }

export const KEY_LENGTH = 32

export function publicKeyOf(privateKey: Uint8Array): Uint8Array {
  if (privateKey.length !== KEY_LENGTH) throw new Error('a private key has 32 bytes')
  return x25519.getPublicKey(privateKey)
}

export function keyPairFrom(privateKey: Uint8Array): KeyPair {
  return { privateKey, publicKey: publicKeyOf(privateKey) }
}

export const generateKeyPair = (): KeyPair => keyPairFrom(randomBytes(KEY_LENGTH))

export function assertPublicKey(publicKey: Uint8Array): void {
  if (publicKey.length !== KEY_LENGTH) throw new Error('a public key has 32 bytes')
}

export function fingerprint(publicKey: Uint8Array): string {
  assertPublicKey(publicKey)
  const hex = Array.from(
    sha256Bytes(utf8(`colmeia:fingerprint:v1:${toBase64Url(publicKey)}`)).slice(0, 10),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('')
  return (hex.match(/.{4}/g) as string[]).join('-')
}
