import { randomBytes, utf8 } from './bytes.js'
import { hkdfSha256 } from './kdf.js'
import { type KeyPair, keyPairFrom } from './keys.js'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const RECOVERY_BYTES = 20
export const RECOVERY_CHARS = 32
export const RECOVERY_INFO = 'colmeia-listening-recovery-v1'

function encode(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
    value &= (1 << bits) - 1
  }
  return out
}

export function generateRecoveryCode(): string {
  return (encode(randomBytes(RECOVERY_BYTES)).match(/.{4}/g) as string[]).join('-')
}

const lookalikes: Record<string, string> = { O: '0', I: '1', L: '1' }

export function recoveryCodeBytes(code: string): Uint8Array {
  const chars = Array.from(code.toUpperCase().replace(/[\s-]/g, ''), (char) => lookalikes[char] ?? char)
  if (chars.length !== RECOVERY_CHARS) throw new Error('the recovery code has a wrong length')
  const out = new Uint8Array(RECOVERY_BYTES)
  let bits = 0
  let value = 0
  let index = 0
  for (const char of chars) {
    const position = ALPHABET.indexOf(char)
    if (position < 0) throw new Error('the recovery code has a character that is not allowed')
    value = (value << 5) | position
    bits += 5
    if (bits >= 8) {
      out[index++] = (value >>> (bits - 8)) & 255
      bits -= 8
      value &= (1 << bits) - 1
    }
  }
  return out
}

export function deriveRecoveryKeyPair(code: string): KeyPair {
  const secret = recoveryCodeBytes(code)
  try {
    return keyPairFrom(hkdfSha256(secret, utf8(RECOVERY_INFO)))
  } finally {
    secret.fill(0)
  }
}
