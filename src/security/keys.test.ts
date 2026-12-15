import { DecryptCommand, GenerateDataKeyCommand } from '@aws-sdk/client-kms'
import { describe, expect, it } from 'vitest'
import { sealedTiers } from '../core/types.js'
import { createKmsKeyProvider, createLocalKeyProvider, loadKeyConfig } from './keys.js'

const kmsEnv = Object.fromEntries(
  sealedTiers.map((tier) => [
    `KMS_KEY_ARN_${tier.toUpperCase()}`,
    `arn:aws:kms:region:000000000000:alias/${tier}`,
  ]),
)

describe('key configuration', () => {
  it('uses one key per tier from the environment', () => {
    const config = loadKeyConfig({ ...kmsEnv, AWS_REGION: 'region' })
    expect(config).toMatchObject({ kind: 'kms', region: 'region' })
    expect(config?.kind === 'kms' && config.keyIds.listening).toBe(
      'arn:aws:kms:region:000000000000:alias/listening',
    )
  })

  it('names every missing variable when only part of the keys is set', () => {
    expect(() => loadKeyConfig({ KMS_KEY_ARN_PAY: 'arn' })).toThrow(/KMS_KEY_ARN_PERSONAL.*AWS_REGION/)
  })

  it('accepts a local key only outside production', () => {
    const FIELD_KEY_LOCAL = Buffer.alloc(32, 9).toString('base64')
    expect(loadKeyConfig({ FIELD_KEY_LOCAL })?.kind).toBe('local')
    expect(() => loadKeyConfig({ FIELD_KEY_LOCAL, NODE_ENV: 'production' })).toThrow(/production/)
    expect(() => loadKeyConfig({ FIELD_KEY_LOCAL: 'short' })).toThrow(/32 bytes/)
  })

  it('has no key without configuration', () => {
    expect(loadKeyConfig({})).toBeUndefined()
  })
})

describe('local keys', () => {
  it('wraps a fresh data key per call and unwraps it only for the same tier', async () => {
    const keys = createLocalKeyProvider(Buffer.alloc(32, 5))
    const first = await keys.generateDataKey('health')
    const second = await keys.generateDataKey('health')
    expect(first.plaintext.equals(second.plaintext)).toBe(false)
    expect(await keys.decryptDataKey('health', first.keyId, first.encrypted)).toEqual(first.plaintext)
    await expect(keys.decryptDataKey('pay', first.keyId, first.encrypted)).rejects.toThrow()
  })
})

describe('key management service keys', () => {
  it('asks for an AES-256 data key with the key and the context of the tier', async () => {
    const sent: unknown[] = []
    const client = {
      send: async (command: unknown) => {
        sent.push(command)
        if (command instanceof GenerateDataKeyCommand) {
          return { Plaintext: new Uint8Array(32).fill(1), CiphertextBlob: new Uint8Array([7, 7, 7]) }
        }
        return { Plaintext: new Uint8Array(32).fill(1) }
      },
    }
    const keyIds = Object.fromEntries(sealedTiers.map((tier) => [tier, `key-${tier}`])) as Record<
      (typeof sealedTiers)[number],
      string
    >
    const keys = createKmsKeyProvider(keyIds, client as never)
    const dataKey = await keys.generateDataKey('self_declared')
    expect(dataKey).toMatchObject({ keyId: 'key-self_declared', encrypted: Buffer.from([7, 7, 7]) })
    await keys.decryptDataKey('self_declared', dataKey.keyId, dataKey.encrypted)
    const [generate, decrypt] = sent as [GenerateDataKeyCommand, DecryptCommand]
    expect(generate.input).toEqual({
      KeyId: 'key-self_declared',
      KeySpec: 'AES_256',
      EncryptionContext: { app: 'enxame', tier: 'self_declared' },
    })
    expect(decrypt).toBeInstanceOf(DecryptCommand)
    expect(decrypt.input).toMatchObject({
      KeyId: 'key-self_declared',
      EncryptionContext: { app: 'enxame', tier: 'self_declared' },
    })
  })
})
