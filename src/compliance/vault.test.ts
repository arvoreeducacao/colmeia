import { createDecipheriv } from 'node:crypto'
import { EncryptCommand } from '@aws-sdk/client-kms'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { describe, expect, it } from 'vitest'
import { createComplianceVault, loadComplianceConfig, parseRecipients } from './vault.js'

const fakeKms = () => {
  const calls: { plaintext: Buffer; context: Record<string, string> }[] = []
  return {
    calls,
    async send(command: unknown) {
      if (!(command instanceof EncryptCommand)) throw new Error('only Encrypt is allowed')
      const plaintext = Buffer.from(command.input.Plaintext as Uint8Array)
      calls.push({ plaintext, context: command.input.EncryptionContext as Record<string, string> })
      return { CiphertextBlob: Buffer.concat([Buffer.from('wrapped:'), plaintext]) }
    },
  }
}

const fakeS3 = () => {
  const puts: { key: string; body: string; tagging: string }[] = []
  return {
    puts,
    async send(command: unknown) {
      if (!(command instanceof PutObjectCommand)) throw new Error('only PutObject is allowed')
      puts.push({
        key: command.input.Key as string,
        body: command.input.Body as string,
        tagging: command.input.Tagging as string,
      })
      return {}
    },
  }
}

const config = {
  keyId: 'arn:aws:kms:us-east-1:111111111111:key/compliance',
  bucket: 'compliance-bucket',
  recipients: [
    { slug: 'lia', email: 'lia@example.com' },
    { slug: 'rui', email: 'rui@example.com' },
  ],
}

const evidence = {
  source: 'recorder',
  externalId: 'meeting-9',
  heldOn: '2027-03-05',
  participants: ['Marcos@example.com', 'rui@example.com'],
  conduct: [300],
  transcript: 'Marcos: frase de teste inventada.',
}

describe('compliance vault', () => {
  it('seals a case once per recipient, leaves out a recipient who is in the conversation and keeps no plaintext', async () => {
    const kms = fakeKms()
    const s3 = fakeS3()
    const sealed = await createComplianceVault({ config, kms, s3 }).seal(evidence)
    expect(sealed?.recipients).toEqual(['lia'])
    expect(kms.calls.map((call) => call.context)).toEqual([
      { app: 'enxame', tier: 'compliance', recipient: 'lia' },
    ])
    expect(s3.puts).toHaveLength(1)
    const put = s3.puts[0] as (typeof s3.puts)[number]
    expect(put.key).toBe(sealed?.objectKey)
    expect(put.key).toMatch(/^cases\/[0-9a-f-]{36}\/evidence\.json$/)
    expect(put.tagging).toBe('for-lia=1')
    expect(put.body).not.toContain('frase de teste')
    expect(put.body).not.toContain('meeting-9')
    const stored = JSON.parse(put.body)
    const key = Buffer.from(stored.envelopes[0].wrapped, 'base64').subarray('wrapped:'.length)
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(stored.iv, 'base64'))
    decipher.setAAD(Buffer.from(stored.id))
    decipher.setAuthTag(Buffer.from(stored.tag, 'base64'))
    const opened = JSON.parse(
      Buffer.concat([decipher.update(Buffer.from(stored.ciphertext, 'base64')), decipher.final()]).toString(),
    )
    expect(opened).toMatchObject({
      externalId: 'meeting-9',
      participants: ['marcos@example.com', 'rui@example.com'],
      conduct: [300],
      transcript: evidence.transcript,
    })
    expect(opened.transcriptSha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('keeps nothing when every recipient is in the conversation', async () => {
    const s3 = fakeS3()
    const vault = createComplianceVault({ config, kms: fakeKms(), s3 })
    expect(await vault.seal({ ...evidence, participants: ['lia@example.com', 'rui@example.com'] })).toBeNull()
    expect(s3.puts).toEqual([])
  })

  it('reads the configuration all or nothing', () => {
    expect(loadComplianceConfig({})).toBeNull()
    expect(() => loadComplianceConfig({ COMPLIANCE_KMS_KEY_ARN: 'k', AWS_REGION: 'us-east-1' })).toThrow(
      /COMPLIANCE_BUCKET/,
    )
    expect(() =>
      loadComplianceConfig({
        COMPLIANCE_BUCKET: 'b',
        COMPLIANCE_RECIPIENTS: 'lia=lia@example.com',
        AWS_REGION: 'us-east-1',
      }),
    ).toThrow(/COMPLIANCE_KMS_KEY_ARN/)
    expect(() => loadComplianceConfig({ COMPLIANCE_BUCKET: 'b' })).toThrow(/AWS_REGION/)
    expect(loadComplianceConfig({ COMPLIANCE_BUCKET: 'b', AWS_REGION: 'us-east-1' })).toEqual({
      region: 'us-east-1',
      keyId: '',
      bucket: 'b',
      recipients: [],
    })
    expect(
      loadComplianceConfig({
        COMPLIANCE_KMS_KEY_ARN: 'k',
        COMPLIANCE_BUCKET: 'b',
        COMPLIANCE_RECIPIENTS: 'lia=Lia@example.com, rui=rui@example.com',
        AWS_REGION: 'us-east-1',
      }),
    ).toEqual({
      region: 'us-east-1',
      keyId: 'k',
      bucket: 'b',
      recipients: [
        { slug: 'lia', email: 'lia@example.com' },
        { slug: 'rui', email: 'rui@example.com' },
      ],
    })
    expect(() => parseRecipients('Lia=lia@example.com')).toThrow()
    expect(() => parseRecipients('a--b=x@example.com')).toThrow()
    expect(() => parseRecipients('lia=a@example.com,lia=b@example.com')).toThrow(/repeats/)
  })
})
