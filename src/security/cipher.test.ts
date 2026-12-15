import { describe, expect, it } from 'vitest'
import { decodeEnvelope, FieldCipher } from './cipher.js'
import { createLocalKeyProvider, type KeyProvider } from './keys.js'

function countingKeys() {
  const inner = createLocalKeyProvider(Buffer.alloc(32, 3))
  const calls = { generate: 0, decrypt: 0 }
  const keys: KeyProvider = {
    generateDataKey: (tier) => {
      calls.generate++
      return inner.generateDataKey(tier)
    },
    decryptDataKey: (tier, keyId, encrypted) => {
      calls.decrypt++
      return inner.decryptDataKey(tier, keyId, encrypted)
    },
  }
  return { keys, calls }
}

describe('field cipher', () => {
  it('opens what it sealed and keeps the plaintext out of the envelope', async () => {
    const cipher = new FieldCipher(createLocalKeyProvider(Buffer.alloc(32, 1)))
    const sealed = await cipher.seal('pay', 'person:p1:salary', 'R$ 9.876,54')
    expect(sealed.toString('latin1')).not.toContain('9.876')
    expect(decodeEnvelope(sealed).keyId).toBe('local:pay')
    expect(await cipher.open('pay', 'person:p1:salary', sealed)).toBe('R$ 9.876,54')
  })

  it('refuses a value moved to another person, field or tier', async () => {
    const cipher = new FieldCipher(createLocalKeyProvider(Buffer.alloc(32, 1)))
    const sealed = await cipher.seal('personal', 'person:p1:phone', '+55 11 90000-0000')
    await expect(cipher.open('personal', 'person:p2:phone', sealed)).rejects.toThrow()
    await expect(cipher.open('personal', 'person:p1:address', sealed)).rejects.toThrow()
    await expect(cipher.open('health', 'person:p1:phone', sealed)).rejects.toThrow()
  })

  it('refuses a tampered value', async () => {
    const cipher = new FieldCipher(createLocalKeyProvider(Buffer.alloc(32, 1)))
    const sealed = await cipher.seal('personal', 'person:p1:phone', '+55 11 90000-0000')
    sealed[sealed.length - 1] = (sealed[sealed.length - 1] as number) ^ 1
    await expect(cipher.open('personal', 'person:p1:phone', sealed)).rejects.toThrow()
  })

  it('reuses a data key per tier for a while and unwraps each data key once', async () => {
    let now = 0
    const { keys, calls } = countingKeys()
    const cipher = new FieldCipher(keys, { now: () => now, keyLifetimeMs: 1000 })
    const sealed = await Promise.all(
      Array.from({ length: 20 }, (_, index) => cipher.seal('personal', `candidate:c${index}:email`, 'x')),
    )
    expect(calls.generate).toBe(1)
    await cipher.seal('pay', 'person:p1:salary', '1')
    expect(calls.generate).toBe(2)
    await Promise.all(
      sealed.map((value, index) => cipher.open('personal', `candidate:c${index}:email`, value)),
    )
    expect(calls.decrypt).toBe(1)
    now = 1001
    await cipher.seal('personal', 'candidate:c1:email', 'x')
    expect(calls.generate).toBe(3)
    await cipher.open('personal', 'candidate:c0:email', sealed[0] as Buffer)
    expect(calls.decrypt).toBe(2)
  })

  it('asks for a new data key after a failure instead of keeping the failure', async () => {
    const inner = createLocalKeyProvider(Buffer.alloc(32, 1))
    let fail = true
    const cipher = new FieldCipher({
      generateDataKey: async (tier) => {
        if (fail) throw new Error('key service unavailable')
        return inner.generateDataKey(tier)
      },
      decryptDataKey: inner.decryptDataKey,
    })
    await expect(cipher.seal('personal', 'person:p1:phone', 'x')).rejects.toThrow('key service unavailable')
    fail = false
    await expect(cipher.seal('personal', 'person:p1:phone', 'x')).resolves.toBeInstanceOf(Buffer)
  })
})
