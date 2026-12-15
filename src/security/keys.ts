import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { DecryptCommand, GenerateDataKeyCommand, KMSClient } from '@aws-sdk/client-kms'
import { type SealedTier, sealedTiers } from '../core/types.js'

export type DataKey = { keyId: string; plaintext: Buffer; encrypted: Buffer }

export type KeyProvider = {
  generateDataKey(tier: SealedTier): Promise<DataKey>
  decryptDataKey(tier: SealedTier, keyId: string, encrypted: Buffer): Promise<Buffer>
}

export type KeyConfig =
  { kind: 'kms'; region: string; keyIds: Record<SealedTier, string> } | { kind: 'local'; masterKey: Buffer }

const envName = (tier: SealedTier) => `KMS_KEY_ARN_${tier.toUpperCase()}`

export function loadKeyConfig(env: NodeJS.ProcessEnv = process.env): KeyConfig | undefined {
  const configured = sealedTiers.filter((tier) => env[envName(tier)])
  if (configured.length > 0) {
    const missing = sealedTiers.filter((tier) => !env[envName(tier)]).map(envName)
    if (!env.AWS_REGION) missing.push('AWS_REGION')
    if (missing.length > 0) throw new Error(`field encryption is missing ${missing.join(', ')}`)
    const keyIds = Object.fromEntries(sealedTiers.map((tier) => [tier, env[envName(tier)] as string]))
    return { kind: 'kms', region: env.AWS_REGION as string, keyIds: keyIds as Record<SealedTier, string> }
  }
  if (!env.FIELD_KEY_LOCAL) return undefined
  if (env.NODE_ENV === 'production') throw new Error('FIELD_KEY_LOCAL is not accepted in production')
  const masterKey = Buffer.from(env.FIELD_KEY_LOCAL, 'base64')
  if (masterKey.length !== 32) throw new Error('FIELD_KEY_LOCAL must be 32 bytes in base64')
  return { kind: 'local', masterKey }
}

export function createKeyProvider(config: KeyConfig): KeyProvider {
  return config.kind === 'kms'
    ? createKmsKeyProvider(config.keyIds, new KMSClient({ region: config.region }))
    : createLocalKeyProvider(config.masterKey)
}

const encryptionContext = (tier: SealedTier) => ({ app: 'enxame', tier })

type KmsClient = Pick<KMSClient, 'send'>

export function createKmsKeyProvider(keyIds: Record<SealedTier, string>, client: KmsClient): KeyProvider {
  return {
    async generateDataKey(tier) {
      const keyId = keyIds[tier]
      const output = await client.send(
        new GenerateDataKeyCommand({
          KeyId: keyId,
          KeySpec: 'AES_256',
          EncryptionContext: encryptionContext(tier),
        }),
      )
      if (!output.Plaintext || !output.CiphertextBlob) throw new Error(`no data key returned for ${tier}`)
      return {
        keyId,
        plaintext: Buffer.from(output.Plaintext),
        encrypted: Buffer.from(output.CiphertextBlob),
      }
    },
    async decryptDataKey(tier, keyId, encrypted) {
      const output = await client.send(
        new DecryptCommand({
          KeyId: keyId,
          CiphertextBlob: encrypted,
          EncryptionContext: encryptionContext(tier),
        }),
      )
      if (!output.Plaintext) throw new Error(`no data key returned for ${tier}`)
      return Buffer.from(output.Plaintext)
    },
  }
}

export function createLocalKeyProvider(masterKey: Buffer): KeyProvider {
  if (masterKey.length !== 32) throw new Error('the local master key must be 32 bytes')
  const wrappingKey = (tier: SealedTier) =>
    Buffer.from(hkdfSync('sha256', masterKey, Buffer.alloc(0), `enxame:${tier}`, 32))
  const keyIdOf = (tier: SealedTier) => `local:${tier}`
  return {
    async generateDataKey(tier) {
      const plaintext = randomBytes(32)
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', wrappingKey(tier), iv)
      cipher.setAAD(Buffer.from(keyIdOf(tier)))
      const sealed = Buffer.concat([cipher.update(plaintext), cipher.final()])
      return { keyId: keyIdOf(tier), plaintext, encrypted: Buffer.concat([iv, cipher.getAuthTag(), sealed]) }
    },
    async decryptDataKey(tier, keyId, encrypted) {
      if (keyId !== keyIdOf(tier)) throw new Error(`the data key does not belong to ${tier}`)
      const decipher = createDecipheriv('aes-256-gcm', wrappingKey(tier), encrypted.subarray(0, 12))
      decipher.setAAD(Buffer.from(keyId))
      decipher.setAuthTag(encrypted.subarray(12, 28))
      return Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()])
    },
  }
}
