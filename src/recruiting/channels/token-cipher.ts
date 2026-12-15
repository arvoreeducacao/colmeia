import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export type TokenCipher = { encrypt(plain: string): string; decrypt(sealed: string): string }

export function createTokenCipher(keyBase64: string): TokenCipher {
  const key = Buffer.from(keyBase64, 'base64')
  if (key.length !== 32) throw new Error('RECRUITING_TOKEN_KEY must be 32 bytes in base64')
  return {
    encrypt(plain) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const sealed = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return ['v1', iv, cipher.getAuthTag(), sealed]
        .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
        .join('.')
    },
    decrypt(value) {
      const [version, iv, tag, sealed] = value.split('.')
      if (version !== 'v1' || !iv || !tag || !sealed) throw new Error('unknown token format')
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
      decipher.setAuthTag(Buffer.from(tag, 'base64url'))
      return Buffer.concat([decipher.update(Buffer.from(sealed, 'base64url')), decipher.final()]).toString(
        'utf8',
      )
    },
  }
}
