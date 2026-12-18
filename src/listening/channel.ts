import { z } from 'zod'
import type { Viewer } from '../core/types.js'
import { channelSubject, fingerprint, fromBase64Url, SEALED_PREFIX } from '../e2e/index.js'
import type { ChannelKeyRow, E2eStore, EnvelopeRow } from './e2e-store.js'
import { ListeningError } from './errors.js'
import { LISTENING_ROLE, type ListeningKeys, wrappedText } from './keys.js'

const publicKeyText = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/)
  .refine((value) => fromBase64Url(value).length === 32)

const sealedPrivateKey = z
  .string()
  .regex(new RegExp(`^${SEALED_PREFIX.replace('.', '\\.')}[A-Za-z0-9_-]{80}$`))

export const registerChannelKeySchema = z.object({
  keyId: z.uuid(),
  publicKey: publicKeyText,
  ciphertext: sealedPrivateKey,
  envelopes: z
    .array(
      z.object({
        holderKind: z.enum(['recipient', 'recovery']),
        holderId: z.uuid(),
        wrapped: wrappedText,
      }),
    )
    .min(2)
    .max(200),
})

export class ListeningChannel {
  constructor(
    private readonly store: E2eStore,
    private readonly keys: ListeningKeys,
  ) {}

  private requireRecipient(viewer: Viewer): void {
    if (!viewer.roles.includes(LISTENING_ROLE))
      throw new ListeningError('forbidden', 'only recipients hold reading keys')
  }

  private view(key: ChannelKeyRow, envelope: string | null) {
    return {
      id: key.id,
      publicKey: key.publicKey,
      fingerprint: fingerprint(fromBase64Url(key.publicKey)),
      createdAt: key.createdAt,
      subject: channelSubject(key.id),
      ciphertext: key.ciphertext,
      envelope,
    }
  }

  async status(viewer: Viewer) {
    this.requireRecipient(viewer)
    const key = await this.store.channelKey()
    if (!key) return { key: null, holders: await this.keys.channelHolders() }
    const mine = await this.store.keyOf(viewer.personId)
    const envelope = mine
      ? await this.store.envelopeOf(channelSubject(key.id), 'recipient', mine.id)
      : undefined
    return { key: this.view(key, envelope ?? null), holders: null }
  }

  async register(viewer: Viewer, body: unknown) {
    this.requireRecipient(viewer)
    const input = registerChannelKeySchema.parse(body)
    const mine = await this.store.keyOf(viewer.personId)
    if (!mine) throw new ListeningError('no_key', 'register a key first')
    const existing = await this.store.channelKey()
    if (existing) {
      if (existing.id === input.keyId && existing.publicKey === input.publicKey) return this.status(viewer)
      throw new ListeningError('invalid_state', 'the channel key already exists')
    }
    const holders = await this.keys.channelHolders()
    if (!holders.recovery) throw new ListeningError('invalid_state', 'there is no recovery key')
    const known = new Set(holders.recipients.map((item) => item.keyId))
    const seen = new Set<string>()
    const subject = channelSubject(input.keyId)
    const rows: EnvelopeRow[] = []
    for (const envelope of input.envelopes) {
      const holder = `${envelope.holderKind}:${envelope.holderId}`
      const valid =
        envelope.holderKind === 'recipient'
          ? known.has(envelope.holderId)
          : envelope.holderId === holders.recovery.id
      if (!valid) throw new ListeningError('invalid_input', 'the envelope holder is not a current holder')
      if (seen.has(holder)) throw new ListeningError('invalid_input', 'the envelope holder repeats')
      seen.add(holder)
      rows.push({
        ...subject,
        holderKind: envelope.holderKind,
        holderId: envelope.holderId,
        wrapped: envelope.wrapped,
      })
    }
    if (!seen.has(`recipient:${mine.id}`) || !seen.has(`recovery:${holders.recovery.id}`))
      throw new ListeningError(
        'invalid_input',
        'the key must be sealed to the viewer and to the recovery key',
      )
    const created = await this.store.createChannelKey(
      {
        id: input.keyId,
        publicKey: input.publicKey,
        ciphertext: input.ciphertext,
        createdBy: viewer.personId,
      },
      rows,
    )
    if (!created) throw new ListeningError('invalid_state', 'the channel key already exists')
    return this.status(viewer)
  }
}
