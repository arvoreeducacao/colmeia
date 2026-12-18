import { utf8 } from './bytes.js'
import { argon2id, hkdfSha256, REPORTER_KEY_COST, sha256Bytes } from './kdf.js'
import { type KeyPair, keyPairFrom } from './keys.js'

export const REPORTER_KEY_INFO = 'colmeia-listening-reporter-v1'
export const REPORTER_SALT_LABEL = 'colmeia-listening-reporter-salt-v1'
export const REPORTER_MIN_ENTROPY_BITS = 128

const CODE_ALPHABET = /^[A-HJ-NP-Z2-9]+$/
const HEX = /^[0-9A-F]+$/

export type ReporterKeyMethod = 'hkdf' | 'argon2id'

export function reporterKeyEntropyBits(key: string): number {
  const compact = key.toUpperCase().replaceAll('-', '')
  if (compact === '') return 0
  if (CODE_ALPHABET.test(compact)) return compact.length * 5
  if (HEX.test(compact)) return compact.length * 4
  return 0
}

export const reporterKeyMethod = (key: string): ReporterKeyMethod =>
  reporterKeyEntropyBits(key) >= REPORTER_MIN_ENTROPY_BITS ? 'hkdf' : 'argon2id'

export async function deriveReporterKeyPair(
  access: { protocol: string; key: string },
  cost: { m: number; t: number; p: number } = REPORTER_KEY_COST,
): Promise<KeyPair & { method: ReporterKeyMethod }> {
  const protocol = access.protocol.toUpperCase()
  const key = access.key.toUpperCase()
  const secret = utf8(`${protocol}:${key}`)
  const method = reporterKeyMethod(key)
  const info = utf8(REPORTER_KEY_INFO)
  const salt = sha256Bytes(utf8(`${REPORTER_SALT_LABEL}:${protocol}`))
  const ikm = method === 'hkdf' ? secret : await argon2id(secret, salt.slice(0, 16), cost)
  const privateKey = hkdfSha256(ikm, info, 32, method === 'hkdf' ? salt : undefined)
  return { ...keyPairFrom(privateKey), method }
}
