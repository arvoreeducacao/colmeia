import { createCipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { EncryptCommand, type KMSClient } from '@aws-sdk/client-kms'
import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3'
import { type Envelope, type HolderKey, type SealSubject, sealFor } from '../e2e/index.js'

export type ComplianceRecipient = { slug: string; email: string }

export type ComplianceConfig = {
  region: string
  keyId: string
  bucket: string
  recipients: ComplianceRecipient[]
}

export const CASE_FIELD = 'evidence'
export const CASE_SUITE = 'HPKE-Base-X25519-HKDF-SHA256-AES-256-GCM'

export const FINDINGS_FIELD = 'findings'

export const caseSubject = (caseId: string): SealSubject => ({ kind: 'case', id: caseId, field: CASE_FIELD })

export const findingsSubject = (caseId: string): SealSubject => ({
  kind: 'case',
  id: caseId,
  field: FINDINGS_FIELD,
})

export type CaseSealing = {
  holders(
    participants: readonly string[],
  ): Promise<{ holders: HolderKey[]; participantsIndex: string[] } | null>
}

export type EvidenceFinding = {
  at: number
  speaker: string
  speakerId?: string
  target: string
  category: string
  quote: string
  reason: string
}

export type ComplianceEvidence = {
  source: string
  externalId: string
  heldOn: string
  participants: string[]
  conduct: number[]
  findings?: EvidenceFinding[]
  transcript: string
}

export type SealedCase = {
  id: string
  objectKey: string
  recipients: string[]
  endToEnd?: {
    ciphertext: string
    envelopes: Envelope[]
    findingsCiphertext: string | null
    findingsEnvelopes: Envelope[]
    participantsIndex: string[]
  }
}

export type ComplianceVault = {
  seal(evidence: ComplianceEvidence): Promise<SealedCase | null>
}

const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function parseRecipients(raw: string): ComplianceRecipient[] {
  const recipients = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const [slug, email] = item.split('=').map((part) => part?.trim() ?? '')
      if (!slug || !email || !slugPattern.test(slug) || slug.length > 24 || !email.includes('@'))
        throw new Error('COMPLIANCE_RECIPIENTS must be slug=email pairs separated by commas')
      return { slug, email: email.toLowerCase() }
    })
  if (new Set(recipients.map((item) => item.slug)).size !== recipients.length)
    throw new Error('COMPLIANCE_RECIPIENTS repeats a slug')
  return recipients
}

export function loadComplianceConfig(env: NodeJS.ProcessEnv = process.env): ComplianceConfig | null {
  const keyId = env.COMPLIANCE_KMS_KEY_ARN?.trim() ?? ''
  const bucket = env.COMPLIANCE_BUCKET?.trim() ?? ''
  const recipients = env.COMPLIANCE_RECIPIENTS?.trim() ?? ''
  if (!keyId && !bucket && !recipients) return null
  const missing = [
    ...(bucket ? [] : ['COMPLIANCE_BUCKET']),
    ...(env.AWS_REGION ? [] : ['AWS_REGION']),
    ...(!keyId && recipients ? ['COMPLIANCE_KMS_KEY_ARN'] : []),
    ...(keyId && !recipients ? ['COMPLIANCE_RECIPIENTS'] : []),
  ]
  if (missing.length > 0) throw new Error(`the compliance vault is missing ${missing.join(', ')}`)
  return {
    region: env.AWS_REGION as string,
    keyId,
    bucket,
    recipients: recipients ? parseRecipients(recipients) : [],
  }
}

export const caseContext = (recipient: string) => ({ app: 'enxame', tier: 'compliance', recipient })

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

export type ComplianceVaultDeps = {
  config: Pick<ComplianceConfig, 'keyId' | 'bucket' | 'recipients'>
  kms?: Pick<KMSClient, 'send'>
  s3: Pick<S3Client, 'send'>
  endToEnd?: CaseSealing
}

const evidencePlaintext = (evidence: ComplianceEvidence, participants: readonly string[]) =>
  JSON.stringify({
    source: evidence.source,
    externalId: evidence.externalId,
    heldOn: evidence.heldOn,
    participants: [...participants].sort(),
    conduct: evidence.conduct,
    findings: evidence.findings ?? [],
    transcript: evidence.transcript,
    transcriptSha256: sha256(evidence.transcript),
  })

async function sealEndToEnd(
  deps: ComplianceVaultDeps,
  evidence: ComplianceEvidence,
  sealing: { holders: HolderKey[]; participantsIndex: string[] },
): Promise<SealedCase> {
  const id = randomUUID()
  const inCase = new Set(evidence.participants.map((email) => email.toLowerCase()))
  const sealed = await sealFor(evidencePlaintext(evidence, [...inCase]), caseSubject(id), sealing.holders)
  const findings = evidence.findings ?? []
  const sealedFindings =
    findings.length > 0
      ? await sealFor(
          JSON.stringify({
            findings: findings.map(({ at, speakerId, category, quote, reason }) => ({
              at,
              speakerId: speakerId ?? null,
              category,
              quote,
              reason,
            })),
          }),
          findingsSubject(id),
          sealing.holders,
        )
      : null
  const objectKey = `cases/${id}/evidence.json`
  await deps.s3.send(
    new PutObjectCommand({
      Bucket: deps.config.bucket,
      Key: objectKey,
      Body: JSON.stringify({
        version: 2,
        id,
        suite: CASE_SUITE,
        subject: caseSubject(id),
        ciphertext: sealed.ciphertext,
        envelopes: sealed.envelopes,
      }),
      ContentType: 'application/json',
      ChecksumAlgorithm: 'SHA256',
    }),
  )
  return {
    id,
    objectKey,
    recipients: [],
    endToEnd: {
      ciphertext: sealed.ciphertext,
      envelopes: sealed.envelopes,
      findingsCiphertext: sealedFindings?.ciphertext ?? null,
      findingsEnvelopes: sealedFindings?.envelopes ?? [],
      participantsIndex: sealing.participantsIndex,
    },
  }
}

export function createComplianceVault(deps: ComplianceVaultDeps): ComplianceVault {
  return {
    async seal(evidence) {
      const endToEnd = await deps.endToEnd?.holders(evidence.participants)
      if (endToEnd) return sealEndToEnd(deps, evidence, endToEnd)
      const kms = deps.kms
      if (!kms || !deps.config.keyId) return null
      const inCase = new Set(evidence.participants.map((email) => email.toLowerCase()))
      const recipients = deps.config.recipients.filter((recipient) => !inCase.has(recipient.email))
      if (recipients.length === 0) return null
      const id = randomUUID()
      const key = randomBytes(32)
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(Buffer.from(id))
      const plaintext = Buffer.from(evidencePlaintext(evidence, [...inCase]))
      const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
      const tag = cipher.getAuthTag()
      try {
        const envelopes = await Promise.all(
          recipients.map(async (recipient) => {
            const output = await kms.send(
              new EncryptCommand({
                KeyId: deps.config.keyId,
                Plaintext: key,
                EncryptionContext: caseContext(recipient.slug),
              }),
            )
            if (!output.CiphertextBlob) throw new Error('the compliance key returned no envelope')
            return {
              recipient: recipient.slug,
              wrapped: Buffer.from(output.CiphertextBlob).toString('base64'),
            }
          }),
        )
        const body = JSON.stringify({
          version: 1,
          id,
          algorithm: 'AES-256-GCM',
          iv: iv.toString('base64'),
          tag: tag.toString('base64'),
          ciphertext: ciphertext.toString('base64'),
          envelopes,
        })
        const objectKey = `cases/${id}/evidence.json`
        await deps.s3.send(
          new PutObjectCommand({
            Bucket: deps.config.bucket,
            Key: objectKey,
            Body: body,
            ContentType: 'application/json',
            ChecksumAlgorithm: 'SHA256',
            Tagging: recipients.map((recipient) => `for-${recipient.slug}=1`).join('&'),
          }),
        )
        return { id, objectKey, recipients: recipients.map((recipient) => recipient.slug) }
      } finally {
        key.fill(0)
        plaintext.fill(0)
      }
    },
  }
}
