import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTokenCipher } from './token-cipher.js'

describe('token cipher', () => {
  const key = randomBytes(32).toString('base64')

  it('seals a token so only the same key opens it', () => {
    const cipher = createTokenCipher(key)
    const sealed = cipher.encrypt('refresh-token')
    expect(sealed).not.toContain('refresh-token')
    expect(sealed).not.toBe(cipher.encrypt('refresh-token'))
    expect(cipher.decrypt(sealed)).toBe('refresh-token')
    expect(() => createTokenCipher(randomBytes(32).toString('base64')).decrypt(sealed)).toThrow()
  })

  it('refuses a key of the wrong size and a value it did not seal', () => {
    expect(() => createTokenCipher(randomBytes(16).toString('base64'))).toThrow('32 bytes')
    expect(() => createTokenCipher(key).decrypt('plain')).toThrow('unknown token format')
  })
})
