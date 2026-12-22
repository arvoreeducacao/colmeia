import { describe, expect, it } from 'vitest'
import {
  aesGcmDecrypt,
  assertPhrase,
  assertPin,
  deriveRecoveryKeyPair,
  deriveReporterKeyPair,
  envelopeSchema,
  fingerprint,
  fromBase64Url,
  generateKeyPair,
  generateRecoveryCode,
  type HolderKey,
  keyWrapSchema,
  openFor,
  openText,
  prfOutputOf,
  publicKeyOf,
  randomBytes,
  recoveryCodeBytes,
  reporterKeyEntropyBits,
  reporterKeyMethod,
  rewrapKey,
  SEALED_PREFIX,
  type SealSubject,
  sealContent,
  sealFor,
  toBase64Url,
  UnlockError,
  unwrapContentKey,
  unwrapWithPasskey,
  unwrapWithPhrase,
  wrapContentKey,
  wrapWithPasskey,
  wrapWithPhrase,
} from './index.js'

const cost = { m: 8 * 1024, t: 1, p: 1 }
const subject: SealSubject = { kind: 'report', id: '11111111-1111-4111-8111-111111111111', field: 'content' }
const holder = (kind: HolderKey['kind'], id: string): HolderKey & { privateKey: Uint8Array } => {
  const pair = generateKeyPair()
  return { kind, id, publicKey: pair.publicKey, privateKey: pair.privateKey }
}

describe('sealing and envelopes', () => {
  it('round trips for every holder and gives each holder its own envelope', async () => {
    const rita = holder('recipient', 'key-rita')
    const renato = holder('recipient', 'key-renato')
    const sealed = await sealFor('Relato com acentuação e emoji 🐝.', subject, [rita, renato])
    expect(sealed.ciphertext.startsWith(SEALED_PREFIX)).toBe(true)
    expect(sealed.ciphertext).not.toContain('Relato')
    expect(sealed.envelopes).toHaveLength(2)
    expect(() => envelopeSchema.parse(sealed.envelopes[0])).not.toThrow()
    for (const person of [rita, renato]) {
      const envelope = sealed.envelopes.find((item) => item.holderId === person.id)
      expect(
        await openFor(sealed.ciphertext, envelope?.wrapped as string, subject, person, person.privateKey),
      ).toBe('Relato com acentuação e emoji 🐝.')
    }
  })

  it('seals the same text differently every time', async () => {
    const rita = holder('recipient', 'key-rita')
    const first = await sealFor('mesmo texto', subject, [rita])
    const second = await sealFor('mesmo texto', subject, [rita])
    expect(first.ciphertext).not.toBe(second.ciphertext)
    expect(first.envelopes[0]?.wrapped).not.toBe(second.envelopes[0]?.wrapped)
  })

  it('refuses a key that is not the holder key', async () => {
    const rita = holder('recipient', 'key-rita')
    const other = generateKeyPair()
    const sealed = await sealFor('texto', subject, [rita])
    const wrapped = sealed.envelopes[0]?.wrapped as string
    await expect(openFor(sealed.ciphertext, wrapped, subject, rita, other.privateKey)).rejects.toThrow()
  })

  it('refuses a wrong subject, field or holder id in the envelope and in the ciphertext', async () => {
    const rita = holder('recipient', 'key-rita')
    const { contentKey, ciphertext } = await sealContent('texto', subject)
    const wrapped = await wrapContentKey(contentKey, subject, rita)
    await expect(
      unwrapContentKey(wrapped, { ...subject, field: 'reporter' }, rita, rita.privateKey),
    ).rejects.toThrow()
    await expect(
      unwrapContentKey(wrapped, { ...subject, id: 'other' }, rita, rita.privateKey),
    ).rejects.toThrow()
    await expect(
      unwrapContentKey(wrapped, { ...subject, kind: 'message' }, rita, rita.privateKey),
    ).rejects.toThrow()
    await expect(
      unwrapContentKey(wrapped, subject, { ...rita, id: 'key-other' }, rita.privateKey),
    ).rejects.toThrow()
    await expect(
      unwrapContentKey(wrapped, subject, { ...rita, kind: 'recovery' }, rita.privateKey),
    ).rejects.toThrow()
    expect(await openText(ciphertext, contentKey, subject)).toBe('texto')
    await expect(openText(ciphertext, contentKey, { ...subject, id: 'other' })).rejects.toThrow()
    await expect(openText(ciphertext, contentKey, { ...subject, field: 'reporter' })).rejects.toThrow()
    await expect(openText(ciphertext, contentKey, { ...subject, kind: 'message' })).rejects.toThrow()
  })

  it('detects tampering with the ciphertext and with the envelope', async () => {
    const rita = holder('recipient', 'key-rita')
    const sealed = await sealFor('texto', subject, [rita])
    const wrapped = sealed.envelopes[0]?.wrapped as string
    const flip = (value: string, at: number) => {
      const bytes = fromBase64Url(value)
      bytes[at] = (bytes[at] as number) ^ 1
      return toBase64Url(bytes)
    }
    const body = sealed.ciphertext.slice(SEALED_PREFIX.length)
    for (const at of [0, 12, fromBase64Url(body).length - 1]) {
      await expect(
        openFor(SEALED_PREFIX + flip(body, at), wrapped, subject, rita, rita.privateKey),
      ).rejects.toThrow()
    }
    for (const at of [0, 31, 40, fromBase64Url(wrapped).length - 1]) {
      await expect(
        openFor(sealed.ciphertext, flip(wrapped, at), subject, rita, rita.privateKey),
      ).rejects.toThrow()
    }
    await expect(openFor('not sealed', wrapped, subject, rita, rita.privateKey)).rejects.toThrow()
    await expect(
      openFor(sealed.ciphertext, wrapped.slice(0, 20), subject, rita, rita.privateKey),
    ).rejects.toThrow()
  })

  it('refuses a content key of the wrong size and identifiers with separators', async () => {
    const rita = holder('recipient', 'key-rita')
    await expect(wrapContentKey(randomBytes(16), subject, rita)).rejects.toThrow()
    await expect(aesGcmDecrypt(randomBytes(16), randomBytes(40), new Uint8Array())).rejects.toThrow()
    await expect(sealFor('texto', { ...subject, id: 'a:b' }, [rita])).rejects.toThrow()
    await expect(sealFor('texto', subject, [])).rejects.toThrow()
  })

  it('re-wraps a content key to a new holder without the plaintext leaving the browser', async () => {
    const recovery = holder('recovery', 'recovery-1')
    const oldKey = holder('recipient', 'key-old')
    const sealed = await sealFor('relato antigo', subject, [oldKey, recovery])
    const recoveryEnvelope = sealed.envelopes.find((item) => item.holderKind === 'recovery')
    const fresh = holder('recipient', 'key-new')
    const rewrapped = await rewrapKey(recoveryEnvelope?.wrapped as string, subject, recovery, fresh)
    expect(rewrapped).toMatchObject({ holderKind: 'recipient', holderId: 'key-new' })
    expect(await openFor(sealed.ciphertext, rewrapped.wrapped, subject, fresh, fresh.privateKey)).toBe(
      'relato antigo',
    )
    await expect(
      openFor(
        sealed.ciphertext,
        rewrapped.wrapped,
        subject,
        { kind: 'recipient', id: 'key-old' },
        fresh.privateKey,
      ),
    ).rejects.toThrow()
  })

  it('derives the public key and a short fingerprint from the private key', () => {
    const pair = generateKeyPair()
    expect(publicKeyOf(pair.privateKey)).toEqual(pair.publicKey)
    expect(fingerprint(pair.publicKey)).toMatch(/^([0-9a-f]{4}-){4}[0-9a-f]{4}$/)
    expect(fingerprint(pair.publicKey)).not.toBe(fingerprint(generateKeyPair().publicKey))
    expect(() => publicKeyOf(randomBytes(31))).toThrow()
  })
})

describe('unlocking the private key', () => {
  const pair = generateKeyPair()
  const prfOutput = randomBytes(32)
  const base = {
    privateKey: pair.privateKey,
    keyId: 'key-1',
    credentialId: 'credential_1',
    prfSalt: toBase64Url(randomBytes(32)),
  }

  it('unlocks with the passkey secret and the PIN', async () => {
    const wrap = await wrapWithPasskey({ ...base, prfOutput, pin: '482913', cost })
    expect(keyWrapSchema.parse(wrap)).toEqual(wrap)
    expect(wrap).toMatchObject({ mode: 'passkey', kdf: { name: 'argon2id', ...cost } })
    expect(JSON.stringify(wrap)).not.toContain(toBase64Url(pair.privateKey))
    const opened = await unwrapWithPasskey({
      wrap,
      keyId: 'key-1',
      prfOutput,
      pin: '482913',
      publicKey: pair.publicKey,
    })
    expect(opened).toEqual(pair.privateKey)
  })

  it('fails with a wrong PIN, a wrong passkey secret or another key id', async () => {
    const wrap = await wrapWithPasskey({ ...base, prfOutput, pin: '482913', cost })
    await expect(
      unwrapWithPasskey({ wrap, keyId: 'key-1', prfOutput, pin: '482914' }),
    ).rejects.toBeInstanceOf(UnlockError)
    await expect(
      unwrapWithPasskey({ wrap, keyId: 'key-1', prfOutput: randomBytes(32), pin: '482913' }),
    ).rejects.toBeInstanceOf(UnlockError)
    await expect(
      unwrapWithPasskey({ wrap, keyId: 'key-2', prfOutput, pin: '482913' }),
    ).rejects.toBeInstanceOf(UnlockError)
    await expect(
      unwrapWithPasskey({
        wrap: { ...wrap, credentialId: 'credential_2' },
        keyId: 'key-1',
        prfOutput,
        pin: '482913',
      }),
    ).rejects.toBeInstanceOf(UnlockError)
  })

  it('fails when the stored public key does not match the unlocked private key', async () => {
    const wrap = await wrapWithPasskey({ ...base, prfOutput, pin: '482913', cost })
    await expect(
      unwrapWithPasskey({
        wrap,
        keyId: 'key-1',
        prfOutput,
        pin: '482913',
        publicKey: generateKeyPair().publicKey,
      }),
    ).rejects.toBeInstanceOf(UnlockError)
  })

  it('fails when the wrap was tampered with or the cost was changed', async () => {
    const wrap = await wrapWithPasskey({ ...base, prfOutput, pin: '482913', cost })
    const bytes = fromBase64Url(wrap.wrapped)
    bytes[20] = (bytes[20] as number) ^ 1
    await expect(
      unwrapWithPasskey({
        wrap: { ...wrap, wrapped: toBase64Url(bytes) },
        keyId: 'key-1',
        prfOutput,
        pin: '482913',
      }),
    ).rejects.toBeInstanceOf(UnlockError)
    await expect(
      unwrapWithPasskey({
        wrap: { ...wrap, kdf: { ...wrap.kdf, t: 2 } },
        keyId: 'key-1',
        prfOutput,
        pin: '482913',
      }),
    ).rejects.toBeInstanceOf(UnlockError)
  })

  it('refuses a short PIN, a short phrase, and a passkey secret of the wrong size', async () => {
    await expect(wrapWithPasskey({ ...base, prfOutput, pin: '12345', cost })).rejects.toThrow()
    await expect(
      wrapWithPasskey({ ...base, prfOutput: randomBytes(16), pin: '482913', cost }),
    ).rejects.toThrow()
    expect(() => assertPin('123456')).not.toThrow()
    expect(() => assertPhrase('uma duas tres quatro')).toThrow()
    expect(() => assertPhrase('uma duas tres quatro cinco')).not.toThrow()
    expect(() => assertPhrase('abcdefghijklmnopqrstuvwxyz')).not.toThrow()
    expect(() => assertPhrase('   ')).toThrow()
  })

  it('refuses a cost that a server could use to exhaust the browser', async () => {
    const wrap = await wrapWithPasskey({ ...base, prfOutput, pin: '482913', cost })
    const huge = { ...wrap, kdf: { ...wrap.kdf, m: 4 * 1024 * 1024 } }
    await expect(
      unwrapWithPasskey({ wrap: huge, keyId: 'key-1', prfOutput, pin: '482913' }),
    ).rejects.toThrow()
  })

  it('unlocks with a phrase, ignoring case and spacing, and fails with another phrase', async () => {
    const wrap = await wrapWithPhrase({
      privateKey: pair.privateKey,
      keyId: 'key-1',
      phrase: 'Cavalo bateria grampo  correto lua',
      cost,
    })
    expect(wrap).toMatchObject({ mode: 'phrase', credentialId: null, prfSalt: null })
    expect(
      await unwrapWithPhrase({
        wrap,
        keyId: 'key-1',
        phrase: ' cavalo BATERIA grampo correto lua',
        publicKey: pair.publicKey,
      }),
    ).toEqual(pair.privateKey)
    await expect(
      unwrapWithPhrase({ wrap, keyId: 'key-1', phrase: 'cavalo bateria grampo correto sol' }),
    ).rejects.toBeInstanceOf(UnlockError)
    await expect(unwrapWithPasskey({ wrap, keyId: 'key-1', prfOutput, pin: '482913' })).rejects.toThrow()
  })

  it('uses the stored default cost when none is given', async () => {
    const wrap = await wrapWithPhrase({
      privateKey: pair.privateKey,
      keyId: 'key-1',
      phrase: 'um dois tres quatro cinco',
    })
    expect(wrap.kdf).toMatchObject({ m: 128 * 1024, t: 4, p: 1 })
    const passkey = await wrapWithPasskey({ ...base, prfOutput, pin: '482913' })
    expect(passkey.kdf).toMatchObject({ m: 64 * 1024, t: 3, p: 1 })
  }, 20_000)

  it('reads the passkey secret from the client results only when it has 32 bytes', () => {
    const secret = randomBytes(32)
    expect(prfOutputOf({ prf: { results: { first: secret.buffer as ArrayBuffer } } })).toEqual(secret)
    expect(prfOutputOf({ prf: { results: { first: randomBytes(16) } } })).toBeNull()
    expect(prfOutputOf({ prf: { enabled: true } })).toBeNull()
    expect(prfOutputOf({})).toBeNull()
  })
})

describe('the recovery code', () => {
  it('has 160 bits in 8 groups and derives the same key pair every time', () => {
    const code = generateRecoveryCode()
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(recoveryCodeBytes(code)).toHaveLength(20)
    const first = deriveRecoveryKeyPair(code)
    const second = deriveRecoveryKeyPair(code.toLowerCase().replaceAll('-', ' '))
    expect(second.publicKey).toEqual(first.publicKey)
    expect(deriveRecoveryKeyPair(generateRecoveryCode()).publicKey).not.toEqual(first.publicKey)
  })

  it('reads look-alike letters as the digits they resemble', () => {
    const code = 'OIL0-1111-2222-3333-4444-5555-6666-7777'
    expect(recoveryCodeBytes(code)).toEqual(recoveryCodeBytes('0110-1111-2222-3333-4444-5555-6666-7777'))
  })

  it('refuses a code with a wrong length or a character outside the alphabet', () => {
    expect(() => recoveryCodeBytes('ABCD-EFGH')).toThrow()
    expect(() => recoveryCodeBytes(`${generateRecoveryCode()}0`)).toThrow()
    expect(() => recoveryCodeBytes('U'.repeat(32))).toThrow()
  })

  it('opens what was sealed to the recovery key and lets the holder re-wrap it to a new recipient key', async () => {
    const code = generateRecoveryCode()
    const pair = deriveRecoveryKeyPair(code)
    const recovery: HolderKey = { kind: 'recovery', id: 'recovery-1', publicKey: pair.publicKey }
    const forgetful = holder('recipient', 'key-old')
    const sealed = await sealFor('relato', subject, [forgetful, recovery])
    const envelope = sealed.envelopes.find((item) => item.holderKind === 'recovery')
    const rebuilt = deriveRecoveryKeyPair(code)
    const fresh = holder('recipient', 'key-new')
    const next = await rewrapKey(
      envelope?.wrapped as string,
      subject,
      { ...recovery, privateKey: rebuilt.privateKey },
      fresh,
    )
    expect(await openFor(sealed.ciphertext, next.wrapped, subject, fresh, fresh.privateKey)).toBe('relato')
    const wrongCode = deriveRecoveryKeyPair(generateRecoveryCode())
    await expect(
      rewrapKey(
        envelope?.wrapped as string,
        subject,
        { ...recovery, privateKey: wrongCode.privateKey },
        fresh,
      ),
    ).rejects.toThrow()
  })
})

describe('the reporter key', () => {
  const fast = { m: 8 * 1024, t: 1, p: 1 }
  const groupsOf = (last: string) => ['WXYZ', '2345', '6789', last].join('-')
  const access = { protocol: 'ABCD-EFGH', key: groupsOf('KMNP') }

  it('counts the entropy of a key and picks the derivation from it', () => {
    expect(reporterKeyEntropyBits(access.key)).toBe(80)
    expect(reporterKeyMethod(access.key)).toBe('argon2id')
    const long = 'ABCDEFGH-JKMNPQRS-TUVWXYZ2-34567ABC-DEFGH234'.replace('I', 'J')
    expect(reporterKeyEntropyBits(long)).toBeGreaterThanOrEqual(128)
    expect(reporterKeyMethod(long)).toBe('hkdf')
    expect(reporterKeyEntropyBits('abc!')).toBe(0)
    expect(reporterKeyEntropyBits('')).toBe(0)
  })

  it('derives the same key pair from the same protocol and key, in any case', async () => {
    const first = await deriveReporterKeyPair(access, fast)
    const second = await deriveReporterKeyPair({ protocol: 'abcd-efgh', key: access.key.toLowerCase() }, fast)
    expect(second.publicKey).toEqual(first.publicKey)
    expect(first.method).toBe('argon2id')
  })

  it('derives another key pair for another protocol or key', async () => {
    const first = await deriveReporterKeyPair(access, fast)
    const otherKey = await deriveReporterKeyPair({ ...access, key: groupsOf('KMNQ') }, fast)
    const otherProtocol = await deriveReporterKeyPair({ ...access, protocol: 'ABCD-EFGJ' }, fast)
    expect(otherKey.publicKey).not.toEqual(first.publicKey)
    expect(otherProtocol.publicKey).not.toEqual(first.publicKey)
  })

  it('derives a key pair with HKDF alone when the key is long enough', async () => {
    const long = 'ABCDEFGH-JKMNPQRS-TUVWXYZ2-34567ABC-DEFGH234'.replace('I', 'J')
    const first = await deriveReporterKeyPair({ protocol: access.protocol, key: long }, fast)
    expect(first.method).toBe('hkdf')
    expect(
      (await deriveReporterKeyPair({ protocol: access.protocol, key: long }, { m: 9 * 1024, t: 2, p: 1 }))
        .publicKey,
    ).toEqual(first.publicKey)
  })

  it('opens what was sealed to the reporter and nothing sealed to someone else', async () => {
    const reporter = await deriveReporterKeyPair(access, fast)
    const reportId = '11111111-1111-4111-8111-111111111111'
    const rita = holder('recipient', 'key-rita')
    const sealed = await sealFor('resposta', subject, [
      rita,
      { kind: 'reporter', id: reportId, publicKey: reporter.publicKey },
    ])
    const again = await deriveReporterKeyPair(access, fast)
    const envelope = sealed.envelopes.find((item) => item.holderKind === 'reporter')
    expect(
      await openFor(
        sealed.ciphertext,
        envelope?.wrapped as string,
        subject,
        { kind: 'reporter', id: reportId },
        again.privateKey,
      ),
    ).toBe('resposta')
    const wrong = await deriveReporterKeyPair({ ...access, key: groupsOf('KMNQ') }, fast)
    await expect(
      openFor(
        sealed.ciphertext,
        envelope?.wrapped as string,
        subject,
        { kind: 'reporter', id: reportId },
        wrong.privateKey,
      ),
    ).rejects.toThrow()
  })

  it('uses the stored default cost for the Argon2id path', async () => {
    const first = await deriveReporterKeyPair(access)
    expect(first.publicKey).toHaveLength(32)
  }, 20_000)
})
