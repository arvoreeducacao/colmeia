import {
  audioSubject,
  channelSubject,
  equalBytes,
  fingerprint,
  fromBase64Url,
  generateKeyPair,
  type HolderKey,
  openAudio,
  openAudioContentKey,
  openContent,
  publicKeyOf,
  sealFor,
  toBase64Url,
  unwrapContentKey,
  wrapContentKey,
} from '../../../../src/e2e/index.js'
import { ListeningRequestError } from './api.js'
import {
  type CaseAudio,
  type ChannelKeyStatus,
  loadCaseAudio,
  loadCaseAudioBytes,
  loadChannelKey,
  postAudioEnvelopes,
  registerChannelKey,
} from './e2e-api.js'
import type { VaultSession } from './vault-session.js'

export type ChannelKeyOutcome = 'exists' | 'created' | 'waiting'

export async function ensureChannelKey(
  session: VaultSession,
  api: {
    load: () => Promise<ChannelKeyStatus>
    register: typeof registerChannelKey
  } = { load: () => loadChannelKey(), register: (input) => registerChannelKey(input) },
): Promise<ChannelKeyOutcome> {
  const status = await api.load()
  if (status.key) return 'exists'
  const holders = status.holders
  if (!holders?.recovery) return 'waiting'
  if (!holders.recipients.some((holder) => holder.keyId === session.keyId)) return 'waiting'
  const keyId = crypto.randomUUID()
  const pair = generateKeyPair()
  try {
    const targets: HolderKey[] = [
      ...holders.recipients.map((holder) => ({
        kind: 'recipient' as const,
        id: holder.keyId,
        publicKey: fromBase64Url(holder.publicKey),
      })),
      {
        kind: 'recovery' as const,
        id: holders.recovery.id,
        publicKey: fromBase64Url(holders.recovery.publicKey),
      },
    ]
    const sealed = await sealFor(pair.privateKey, channelSubject(keyId), targets)
    await api.register({
      keyId,
      publicKey: toBase64Url(pair.publicKey),
      ciphertext: sealed.ciphertext,
      envelopes: sealed.envelopes.flatMap((envelope) =>
        envelope.holderKind === 'recipient' || envelope.holderKind === 'recovery'
          ? [{ holderKind: envelope.holderKind, holderId: envelope.holderId, wrapped: envelope.wrapped }]
          : [],
      ),
    })
    return 'created'
  } catch (error) {
    if (error instanceof ListeningRequestError && error.status === 409) return 'exists'
    throw error
  } finally {
    pair.privateKey.fill(0)
  }
}

export type ChannelFingerprint = { kind: 'verified'; fingerprint: string } | { kind: 'mismatch' }

export async function channelFingerprint(
  session: VaultSession,
  load: () => Promise<ChannelKeyStatus> = () => loadChannelKey(),
): Promise<ChannelFingerprint | null> {
  const key = (await load()).key
  if (!key?.envelope) return null
  const sealingKey = await unwrapContentKey(
    key.envelope,
    key.subject,
    { kind: 'recipient', id: session.keyId },
    session.privateKey,
  )
  const channelPrivate = await openContent(key.ciphertext, sealingKey, key.subject)
  sealingKey.fill(0)
  try {
    const publicKey = fromBase64Url(key.publicKey)
    if (!equalBytes(publicKeyOf(channelPrivate), publicKey)) return { kind: 'mismatch' }
    return { kind: 'verified', fingerprint: fingerprint(publicKey) }
  } finally {
    channelPrivate.fill(0)
  }
}

export type OpenedAudio = { kind: 'audio'; bytes: Uint8Array; contentType: string } | { kind: 'unshared' }

export type AudioApi = {
  detail: (caseId: string) => Promise<CaseAudio>
  bytes: (caseId: string) => Promise<Uint8Array>
  share: typeof postAudioEnvelopes
}

const liveApi: AudioApi = {
  detail: (caseId) => loadCaseAudio(caseId),
  bytes: (caseId) => loadCaseAudioBytes(caseId),
  share: (caseId, envelopes) => postAudioEnvelopes(caseId, envelopes),
}

async function contentKeyOf(detail: CaseAudio, session: VaultSession): Promise<Uint8Array | null> {
  const me = { kind: 'recipient' as const, id: session.keyId }
  if (detail.envelope) return unwrapContentKey(detail.envelope, detail.subject, me, session.privateKey)
  const channel = detail.channel
  if (!channel?.envelope) return null
  const sealingKey = await unwrapContentKey(channel.envelope, channel.subject, me, session.privateKey)
  const channelPrivate = await openContent(channel.ciphertext, sealingKey, channel.subject)
  sealingKey.fill(0)
  try {
    return await openAudioContentKey(channel.audioEnvelope, detail.audioId, {
      keyId: channel.id,
      privateKey: channelPrivate,
    })
  } finally {
    channelPrivate.fill(0)
  }
}

async function shareWithReaders(
  caseId: string,
  detail: CaseAudio,
  contentKey: Uint8Array,
  api: AudioApi,
): Promise<void> {
  const holders = detail.holders
  if (!holders) return
  const targets = [
    ...holders.recipients.map((holder) => ({
      kind: 'recipient' as const,
      id: holder.keyId,
      publicKey: holder.publicKey,
    })),
    ...(holders.recovery
      ? [{ kind: 'recovery' as const, id: holders.recovery.id, publicKey: holders.recovery.publicKey }]
      : []),
  ]
  const envelopes = await Promise.all(
    targets.map(async (target) => ({
      target,
      wrapped: await wrapContentKey(contentKey, audioSubject(detail.audioId), {
        kind: target.kind,
        id: target.id,
        publicKey: fromBase64Url(target.publicKey),
      }),
    })),
  )
  if (envelopes.length > 0) await api.share(caseId, envelopes)
}

export async function openCaseAudio(
  caseId: string,
  session: VaultSession,
  api: AudioApi = liveApi,
): Promise<OpenedAudio> {
  const detail = await api.detail(caseId)
  const contentKey = await contentKeyOf(detail, session)
  if (!contentKey) return { kind: 'unshared' }
  try {
    const bytes = await openAudio(await api.bytes(caseId), contentKey, detail.audioId)
    if (!detail.envelope) await shareWithReaders(caseId, detail, contentKey, api).catch(() => undefined)
    return { kind: 'audio', bytes, contentType: detail.contentType }
  } finally {
    contentKey.fill(0)
  }
}
