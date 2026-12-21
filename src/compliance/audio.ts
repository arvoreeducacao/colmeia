import type { Readable } from 'node:stream'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { bearerMatches } from '../conversations/api.js'
import type { Viewer } from '../core/types.js'
import {
  audioContentType,
  audioSubject,
  channelSubject,
  channelSuite,
  fingerprint,
  fromBase64Url,
  MAX_AUDIO_BYTES,
  MIN_AUDIO_BYTES,
  sha256Hex,
} from '../e2e/index.js'
import type { E2eStore, EnvelopeRow } from '../listening/e2e-store.js'
import { ListeningError } from '../listening/errors.js'
import type { ListeningKeys } from '../listening/keys.js'
import { wrappedText } from '../listening/keys.js'
import type { ReadAudit } from '../security/audit.js'
import { type AudioObjects, UPLOAD_CHECKSUM_HEADER, uploadChecksumOf } from './audio-objects.js'
import { type AudioRow, audioObjectKeyOf, type ComplianceAudioStore } from './audio-store.js'
import type { ComplianceStore } from './store.js'

export const UPLOAD_TTL_SECONDS = 15 * 60
export const SHARE_BATCH = 200

export type AudioErrorCode =
  | 'no_channel_key'
  | 'unknown_meeting'
  | 'not_kept'
  | 'wrong_key'
  | 'too_large'
  | 'too_small'
  | 'already_uploaded'
  | 'audio_id_taken'
  | 'not_uploaded'
  | 'size_mismatch'
  | 'checksum_mismatch'
  | 'unknown_upload'

const audioStatus: Record<AudioErrorCode, ContentfulStatusCode> = {
  no_channel_key: 404,
  unknown_meeting: 404,
  unknown_upload: 404,
  not_kept: 409,
  wrong_key: 409,
  already_uploaded: 409,
  audio_id_taken: 409,
  not_uploaded: 409,
  size_mismatch: 409,
  checksum_mismatch: 409,
  too_large: 413,
  too_small: 400,
}

export class AudioError extends Error {
  constructor(
    readonly code: AudioErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'AudioError'
  }
}

export const startUploadSchema = z.object({
  source: z.string().trim().min(1).max(200),
  externalId: z.string().trim().min(1).max(500),
  audioId: z.uuid(),
  keyId: z.uuid(),
  envelope: wrappedText,
  byteSize: z.number().int().positive(),
  sha256: sha256Hex,
  contentType: audioContentType,
})

const holderTarget = z.object({
  kind: z.enum(['recipient', 'recovery']),
  id: z.uuid(),
  publicKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
})

export const shareSchema = z.object({
  envelopes: z
    .array(z.object({ target: holderTarget, wrapped: wrappedText }))
    .min(1)
    .max(SHARE_BATCH),
})

export type ComplianceAudioDeps = {
  store: ComplianceAudioStore
  cases: Pick<ComplianceStore, 'open'>
  e2e: E2eStore
  keys: Pick<ListeningKeys, 'caseViewer' | 'audioHolders'>
  audit: ReadAudit
  objects: AudioObjects
  index: (field: string, value: string) => string
  meetingKnown: (source: string, externalId: string) => Promise<boolean>
  keepAudio: boolean
  now?: () => Date
}

export class ComplianceAudio {
  private sweeper: ReturnType<typeof setInterval> | null = null

  constructor(private readonly deps: ComplianceAudioDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  async channelKey() {
    const key = await this.deps.e2e.channelKey()
    if (!key) throw new AudioError('no_channel_key', 'no recipient has created the channel key yet')
    return {
      keyId: key.id,
      publicKey: key.publicKey,
      fingerprint: fingerprint(fromBase64Url(key.publicKey)),
      suite: channelSuite,
    }
  }

  async purge(): Promise<number> {
    const stale = await this.deps.store.stalePending(new Date(this.now().getTime() - 60 * 60 * 1000))
    const discarded = await this.deps.store.ofDiscardedCases()
    for (const audio of [...stale, ...discarded]) {
      await this.deps.objects.remove(audio.objectKey)
      await this.deps.store.drop(audio.id)
    }
    return stale.length + discarded.length
  }

  startCleanup(intervalMs = 60 * 60 * 1000): void {
    if (this.sweeper) return
    this.sweeper = setInterval(() => {
      this.purge().catch((error: unknown) =>
        console.error('audio cleanup failed', error instanceof Error ? error.name : 'unknown'),
      )
    }, intervalMs)
    this.sweeper.unref()
  }

  stopCleanup(): void {
    if (this.sweeper) clearInterval(this.sweeper)
    this.sweeper = null
  }

  async start(body: unknown) {
    const input = startUploadSchema.parse(body)
    if (input.byteSize > MAX_AUDIO_BYTES) throw new AudioError('too_large', 'the audio is too large')
    if (input.byteSize < MIN_AUDIO_BYTES) throw new AudioError('too_small', 'the audio is too small')
    const found = await this.deps.store.caseByDedupe(
      this.deps.index('compliance_case', `${input.source}:${input.externalId}`),
    )
    if (!found) {
      const known = await this.deps.meetingKnown(input.source, input.externalId)
      throw known
        ? new AudioError('not_kept', 'the meeting is not kept for compliance')
        : new AudioError('unknown_meeting', 'the meeting is unknown')
    }
    if (!this.deps.keepAudio || !found.hasCiphertext)
      throw new AudioError('not_kept', 'the meeting is not kept for compliance')
    const channel = await this.deps.e2e.channelKey()
    if (!channel) throw new AudioError('no_channel_key', 'no recipient has created the channel key yet')
    if (channel.id !== input.keyId)
      throw new AudioError('wrong_key', 'the key id is not the current channel key')
    await this.purge().catch(() => undefined)
    const objectKey = audioObjectKeyOf(found.id, input.audioId)
    const expiresAt = new Date(this.now().getTime() + UPLOAD_TTL_SECONDS * 1000)
    const envelope: EnvelopeRow = {
      ...audioSubject(input.audioId),
      holderKind: 'channel',
      holderId: channel.id,
      wrapped: input.envelope,
    }
    const reservation = await this.deps.store.reserve(
      {
        id: input.audioId,
        caseId: found.id,
        channelKeyId: channel.id,
        objectKey,
        byteSize: input.byteSize,
        sha256: input.sha256,
        contentType: input.contentType,
        expiresAt: expiresAt.toISOString(),
      },
      envelope,
    )
    if (reservation.status === 'exists')
      throw new AudioError('already_uploaded', 'the audio was already delivered')
    if (reservation.status === 'conflict') throw new AudioError('audio_id_taken', 'the audio id is taken')
    if (reservation.replaced) await this.deps.objects.remove(reservation.replaced).catch(() => undefined)
    const url = await this.deps.objects.presignPut(objectKey, {
      size: input.byteSize,
      sha256: input.sha256,
      expiresIn: UPLOAD_TTL_SECONDS,
    })
    return {
      audioId: input.audioId,
      upload: {
        method: 'PUT' as const,
        url,
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(input.byteSize),
          [UPLOAD_CHECKSUM_HEADER]: uploadChecksumOf(input.sha256),
        },
        expiresAt: expiresAt.toISOString(),
      },
    }
  }

  async complete(audioId: string) {
    const audio = await this.deps.store.byId(z.uuid().parse(audioId))
    if (!audio) throw new AudioError('unknown_upload', 'the upload is unknown')
    if (audio.status === 'ready') return { audioId: audio.id, status: 'ready' as const }
    const stored = await this.deps.objects.head(audio.objectKey)
    if (!stored) throw new AudioError('not_uploaded', 'the object is not in the bucket yet')
    if (stored.size !== audio.byteSize)
      throw new AudioError('size_mismatch', 'the object size differs from the declared size')
    if (stored.sha256 !== null && stored.sha256 !== audio.sha256)
      throw new AudioError('checksum_mismatch', 'the object checksum differs from the declared checksum')
    await this.deps.store.markReady(audio.id)
    return { audioId: audio.id, status: 'ready' as const }
  }

  async summaryOf(caseId: string): Promise<{ id: string; size: number; contentType: string } | null> {
    const audio = await this.deps.store.readyOf(caseId)
    return audio ? { id: audio.id, size: audio.byteSize, contentType: audio.contentType } : null
  }

  private async readable(viewer: Viewer, caseId: string) {
    const access = await this.deps.keys.caseViewer(viewer)
    if (!access) throw new ListeningError('forbidden', 'only recipients read cases')
    if (!(await this.deps.cases.open(caseId, access.excludedIndex)))
      throw new ListeningError('not_found', 'case not found')
    const audio = await this.deps.store.readyOf(caseId)
    if (!audio) throw new ListeningError('not_found', 'audio not found')
    return { access, audio }
  }

  async detail(viewer: Viewer, caseId: string) {
    const { access, audio } = await this.readable(viewer, caseId)
    const subject = audioSubject(audio.id)
    const own = access.keyId ? await this.deps.e2e.envelopeOf(subject, 'recipient', access.keyId) : undefined
    const base = {
      audioId: audio.id,
      subject,
      size: audio.byteSize,
      contentType: audio.contentType,
      keyId: access.keyId,
      envelope: own ?? null,
    }
    if (own) return { ...base, channel: null, holders: null }
    const channel = await this.deps.e2e.channelKey()
    const audioEnvelope = channel ? await this.deps.store.channelEnvelopeOf(audio.id, channel.id) : undefined
    if (!channel || !audioEnvelope || audio.channelKeyId !== channel.id)
      return { ...base, channel: null, holders: null }
    const channelEnvelope = access.keyId
      ? await this.deps.e2e.envelopeOf(channelSubject(channel.id), 'recipient', access.keyId)
      : undefined
    const participants = (await this.deps.store.participantsOf(caseId)) ?? []
    return {
      ...base,
      channel: {
        id: channel.id,
        subject: channelSubject(channel.id),
        ciphertext: channel.ciphertext,
        envelope: channelEnvelope ?? null,
        audioEnvelope,
      },
      holders: await this.deps.keys.audioHolders(participants),
    }
  }

  async download(viewer: Viewer, caseId: string): Promise<{ stream: Readable; audio: AudioRow }> {
    const { audio } = await this.readable(viewer, caseId)
    await this.deps.audit.record([
      {
        reader: { personId: viewer.personId, purpose: 'compliance_case' },
        subject: { kind: 'case', id: caseId },
        field: 'audio',
        tier: 'listening',
        allowed: true,
      },
    ])
    return { stream: await this.deps.objects.get(audio.objectKey), audio }
  }

  async share(viewer: Viewer, caseId: string, body: unknown) {
    const { access, audio } = await this.readable(viewer, caseId)
    const { envelopes } = shareSchema.parse(body)
    if (!access.keyId) throw new ListeningError('no_key', 'register a key first')
    const channel = await this.deps.e2e.channelKey()
    const held = channel
      ? await this.deps.e2e.envelopeOf(channelSubject(channel.id), 'recipient', access.keyId)
      : undefined
    const own = await this.deps.e2e.envelopeOf(audioSubject(audio.id), 'recipient', access.keyId)
    if (!held && !own) throw new ListeningError('forbidden', 'the viewer holds no envelope for this audio')
    const participants = (await this.deps.store.participantsOf(caseId)) ?? []
    const holders = await this.deps.keys.audioHolders(participants)
    const subject = audioSubject(audio.id)
    const rows: EnvelopeRow[] = []
    for (const item of envelopes) {
      const valid =
        item.target.kind === 'recipient'
          ? holders.recipients.some(
              (holder) => holder.keyId === item.target.id && holder.publicKey === item.target.publicKey,
            )
          : holders.recovery?.id === item.target.id && holders.recovery.publicKey === item.target.publicKey
      if (!valid) continue
      rows.push({ ...subject, holderKind: item.target.kind, holderId: item.target.id, wrapped: item.wrapped })
    }
    const created = await this.deps.e2e.insertEnvelopes(rows)
    return { created, skipped: envelopes.length - created }
  }
}

export function createAudioHooks(audio: ComplianceAudio, token: string): Hono {
  const hooks = new Hono()
  hooks.use('*', async (c, next) => {
    if (!bearerMatches(c.req.header('authorization'), token)) return c.json({ error: 'unauthorized' }, 401)
    await next()
  })
  hooks.use('*', bodyLimit({ maxSize: 16 * 1024 }))
  hooks.onError((error, c) => {
    if (error instanceof AudioError) return c.json({ error: error.code }, audioStatus[error.code])
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  hooks.get('/key', async (c) => c.json(await audio.channelKey()))
  hooks.post('/uploads', async (c) => c.json(await audio.start(await c.req.json()), 201))
  hooks.post('/uploads/:audioId/complete', async (c) => c.json(await audio.complete(c.req.param('audioId'))))
  return hooks
}
