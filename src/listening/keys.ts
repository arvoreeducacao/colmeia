import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import {
  CONTENT_KEY_LENGTH,
  deriveReporterKeyPair,
  fingerprint,
  fromBase64Url,
  type HolderKey,
  type KeyPair,
  keyWrapSchema,
  type SealSubject,
  subjectSchema,
  toBase64Url,
} from '../e2e/index.js'
import type { FieldVault } from '../security/vault.js'
import type {
  E2eStore,
  EnvelopeRow,
  KeyRow,
  PendingItem,
  RecoveryKeyRow,
  RecoveryRequestRow,
  WrapRow,
} from './e2e-store.js'
import { ListeningError } from './errors.js'
import type { Notifier } from './notify.js'
import { listeningText } from './slack.js'

export const LISTENING_ROLE = 'listening_recipient' as const
export const GRANT_BATCH = 100
const MAX_GRANTS_PER_REQUEST = 200
const REPORTER_DERIVATIONS = 2
const WRAPPED_LENGTH = 32 + CONTENT_KEY_LENGTH + 16

const usesCaseIndex = (kind: SealSubject['kind']) => kind === 'case' || kind === 'audio'
const displayName = (person: Pick<Person, 'name' | 'preferredName'>) => person.preferredName ?? person.name
const brief = (person: Person | undefined) => (person ? { id: person.id, name: person.name } : null)
const manages = (viewer: Viewer) => viewer.roles.some((role) => role === 'people_team' || role === 'admin')

const publicKeyText = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/)
  .refine((value) => fromBase64Url(value).length === 32)

export const wrappedText = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/)
  .refine((value) => value.length % 4 !== 1 && fromBase64Url(value).length === WRAPPED_LENGTH)

const targetSchema = z.object({
  kind: z.enum(['recipient', 'recovery', 'reporter']),
  id: z.uuid(),
  publicKey: publicKeyText,
})

const itemSubject = subjectSchema.extend({ id: z.uuid() })

export const registerKeySchema = z.object({
  keyId: z.uuid(),
  publicKey: publicKeyText,
  wrap: keyWrapSchema,
  replace: z.boolean().default(false),
})

export const grantsSchema = z.object({
  grants: z
    .array(z.object({ subject: itemSubject, target: targetSchema, wrapped: wrappedText }))
    .max(MAX_GRANTS_PER_REQUEST),
})

export const recoveryRequestSchema = z.object({
  keyId: z.uuid(),
  publicKey: publicKeyText,
  wrap: keyWrapSchema,
  device: z.string().trim().min(1).max(80).optional(),
})

export const recoveredSchema = z.object({
  envelopes: z.array(z.object({ subject: itemSubject, wrapped: wrappedText })).max(MAX_GRANTS_PER_REQUEST),
})

export type ReportHolderInput = { id: string; excluded: string[]; reporterPublicKey: string | null }

export type HolderSet = {
  recipients: { keyId: string; personId: string; publicKey: string }[]
  recovery: { id: string; publicKey: string } | null
  reporter: { id: string; publicKey: string } | null
}

export type KeysDeps = {
  store: E2eStore
  core: CoreStore
  roles: { holders(role: typeof LISTENING_ROLE): Promise<string[]> }
  vault: Pick<FieldVault, 'index'>
  notify: Notifier
  baseUrl: string
  reporterCost?: { m: number; t: number; p: number }
}

const asHolder = (kind: HolderKey['kind'], id: string, publicKey: string): HolderKey => ({
  kind,
  id,
  publicKey: fromBase64Url(publicKey),
})

export const holdersOf = (set: HolderSet, options: { reporter: boolean }): HolderKey[] => [
  ...set.recipients.map((recipient) => asHolder('recipient', recipient.keyId, recipient.publicKey)),
  ...(set.recovery ? [asHolder('recovery', set.recovery.id, set.recovery.publicKey)] : []),
  ...(options.reporter && set.reporter
    ? [asHolder('reporter', set.reporter.id, set.reporter.publicKey)]
    : []),
]

const wrapView = (wrap: WrapRow) => ({
  id: wrap.id,
  mode: wrap.mode,
  credentialId: wrap.credentialId,
  prfSalt: wrap.prfSalt,
  kdf: wrap.kdf,
  wrapped: wrap.wrapped,
  createdAt: wrap.createdAt,
})

export class ListeningKeys {
  private active = 0
  private readonly waiting: (() => void)[] = []

  constructor(private readonly deps: KeysDeps) {}

  private get store() {
    return this.deps.store
  }

  private url(path: string) {
    return `${this.deps.baseUrl.replace(/\/$/, '')}${path}`
  }

  excludedIndex(personId: string): string {
    return this.deps.vault.index('listening_excluded', personId)
  }

  caseIndex(email: string): string {
    return this.deps.vault.index('compliance_participant', email.trim().toLowerCase())
  }

  private async derive(access: { protocol: string; key: string }): Promise<KeyPair & { method: string }> {
    while (this.active >= REPORTER_DERIVATIONS)
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    this.active++
    try {
      return await deriveReporterKeyPair(access, this.deps.reporterCost)
    } finally {
      this.active--
      this.waiting.shift()?.()
    }
  }

  async reporterKeyPair(access: { protocol: string; key: string }): Promise<KeyPair> {
    return this.derive(access)
  }

  async currentRecipientIds(): Promise<Set<string>> {
    return new Set(await this.deps.roles.holders(LISTENING_ROLE))
  }

  async recipientKeys(): Promise<KeyRow[]> {
    const ids = await this.currentRecipientIds()
    return (await this.store.keys()).filter((key) => ids.has(key.personId))
  }

  async eligible(excluded: readonly string[]): Promise<KeyRow[]> {
    return (await this.recipientKeys()).filter((key) => !excluded.includes(this.excludedIndex(key.personId)))
  }

  async holderSet(report: ReportHolderInput): Promise<HolderSet> {
    const [keys, recovery] = await Promise.all([
      this.eligible(report.excluded),
      this.store.activeRecoveryKey(),
    ])
    return {
      recipients: keys.map((key) => ({ keyId: key.id, personId: key.personId, publicKey: key.publicKey })),
      recovery: recovery ? { id: recovery.id, publicKey: recovery.publicKey } : null,
      reporter: report.reporterPublicKey ? { id: report.id, publicKey: report.reporterPublicKey } : null,
    }
  }

  async caseHolders(
    participantEmails: readonly string[],
  ): Promise<{ holders: HolderKey[]; participantsIndex: string[] } | null> {
    const emails = new Set(participantEmails.map((email) => email.trim().toLowerCase()))
    const people = new Map((await this.deps.core.listPeople()).map((person) => [person.id, person]))
    const keys = (await this.recipientKeys()).filter((key) => {
      const person = people.get(key.personId)
      return person && !emails.has(person.workEmail.toLowerCase())
    })
    if (keys.length === 0) return null
    const recovery = await this.store.activeRecoveryKey()
    return {
      holders: [
        ...keys.map((key) => asHolder('recipient', key.id, key.publicKey)),
        ...(recovery ? [asHolder('recovery', recovery.id, recovery.publicKey)] : []),
      ],
      participantsIndex: [...emails].sort().map((email) => this.caseIndex(email)),
    }
  }

  async channelHolders(): Promise<{
    recipients: { keyId: string; publicKey: string }[]
    recovery: { id: string; publicKey: string } | null
  }> {
    const [keys, recovery] = await Promise.all([this.recipientKeys(), this.store.activeRecoveryKey()])
    return {
      recipients: keys.map((key) => ({ keyId: key.id, publicKey: key.publicKey })),
      recovery: recovery ? { id: recovery.id, publicKey: recovery.publicKey } : null,
    }
  }

  async audioHolders(participantsIndex: readonly string[]): Promise<{
    recipients: { keyId: string; publicKey: string }[]
    recovery: { id: string; publicKey: string } | null
  }> {
    const people = new Map((await this.deps.core.listPeople()).map((person) => [person.id, person]))
    const [keys, recovery] = await Promise.all([this.recipientKeys(), this.store.activeRecoveryKey()])
    return {
      recipients: keys
        .filter((key) => {
          const person = people.get(key.personId)
          return person && !participantsIndex.includes(this.caseIndex(person.workEmail))
        })
        .map((key) => ({ keyId: key.id, publicKey: key.publicKey })),
      recovery: recovery ? { id: recovery.id, publicKey: recovery.publicKey } : null,
    }
  }

  async caseViewer(viewer: Viewer): Promise<{ keyId: string | null; excludedIndex: string } | null> {
    if (!viewer.roles.includes(LISTENING_ROLE)) return null
    const [person, key] = await Promise.all([
      this.deps.core.getPerson(viewer.personId),
      this.store.keyOf(viewer.personId),
    ])
    if (!person) return null
    return { keyId: key?.id ?? null, excludedIndex: this.caseIndex(person.workEmail) }
  }

  caseEnvelope(caseId: string, keyId: string): Promise<string | undefined> {
    return this.store.envelopeOf({ kind: 'case', id: caseId, field: 'evidence' }, 'recipient', keyId)
  }

  async caseFindingsEnvelopes(caseIds: readonly string[], keyId: string): Promise<Map<string, string>> {
    const found = await this.store.envelopesFor(
      'recipient',
      keyId,
      caseIds.map((id) => ({ kind: 'case' as const, id, field: 'findings' })),
    )
    return new Map(
      caseIds.flatMap((id) => {
        const wrapped = found.get(`case:${id}:findings`)
        return wrapped ? [[id, wrapped] as const] : []
      }),
    )
  }

  async tellRecipients(text: string, also: readonly (Person | undefined)[] = []): Promise<void> {
    const ids = await this.currentRecipientIds()
    const people = await this.deps.core.listPeople()
    const told = new Set<string>()
    for (const person of [...people.filter((item) => ids.has(item.id)), ...also]) {
      if (!person || told.has(person.id)) continue
      told.add(person.id)
      await this.deps.notify(person, text)
    }
  }

  private requireRecipient(viewer: Viewer): void {
    if (!viewer.roles.includes(LISTENING_ROLE))
      throw new ListeningError('forbidden', 'only recipients hold reading keys')
  }

  private async personOrThrow(id: string): Promise<Person> {
    const person = await this.deps.core.getPerson(id)
    if (!person) throw new ListeningError('not_found', 'person not found')
    return person
  }

  async status(viewer: Viewer) {
    this.requireRecipient(viewer)
    const [key, recovery, request] = await Promise.all([
      this.store.keyOf(viewer.personId),
      this.store.activeRecoveryKey(),
      this.store.openRequests(),
    ])
    const wraps = key ? await this.store.wraps(key.id) : []
    const mine = request.find((item) => item.personId === viewer.personId)
    return {
      key: key
        ? {
            id: key.id,
            publicKey: key.publicKey,
            fingerprint: fingerprint(fromBase64Url(key.publicKey)),
            createdAt: key.createdAt,
            wraps: wraps.map(wrapView),
          }
        : null,
      recovery: recovery
        ? {
            id: recovery.id,
            publicKey: recovery.publicKey,
            fingerprint: fingerprint(fromBase64Url(recovery.publicKey)),
          }
        : null,
      request: mine
        ? { id: mine.id, keyId: mine.keyId, publicKey: mine.publicKey, createdAt: mine.createdAt }
        : null,
    }
  }

  async register(viewer: Viewer, body: unknown) {
    this.requireRecipient(viewer)
    const input = registerKeySchema.parse(body)
    const existing = await this.store.keyOf(viewer.personId)
    if (existing && !input.replace) throw new ListeningError('invalid_state', 'the person already has a key')
    if (await this.store.keyById(input.keyId))
      throw new ListeningError('invalid_state', 'the key id is taken')
    await this.store.registerKey(
      { id: input.keyId, personId: viewer.personId, publicKey: input.publicKey },
      randomUUID(),
      input.wrap,
    )
    const person = await this.personOrThrow(viewer.personId)
    const print = fingerprint(fromBase64Url(input.publicKey))
    await this.tellRecipients(
      existing
        ? listeningText.keyReplaced(displayName(person), print)
        : listeningText.keyRegistered(displayName(person), print),
    )
    return this.status(viewer)
  }

  async addWrap(viewer: Viewer, body: unknown) {
    this.requireRecipient(viewer)
    const wrap = z.object({ wrap: keyWrapSchema }).parse(body).wrap
    const key = await this.store.keyOf(viewer.personId)
    if (!key) throw new ListeningError('no_key', 'register a key first')
    if (!(await this.store.addWrap(randomUUID(), key.id, wrap)))
      throw new ListeningError('invalid_state', 'this passkey or phrase is already registered')
    return this.status(viewer)
  }

  async removeWrap(viewer: Viewer, wrapId: string) {
    this.requireRecipient(viewer)
    const key = await this.store.keyOf(viewer.personId)
    if (!key) throw new ListeningError('no_key', 'register a key first')
    const result = await this.store.removeWrap(key.id, wrapId)
    if (result === 'missing') throw new ListeningError('not_found', 'wrap not found')
    if (result === 'last') throw new ListeningError('invalid_state', 'a key keeps at least one way to unlock')
    return this.status(viewer)
  }

  async dropRecipient(personId: string): Promise<void> {
    await this.store.deleteKeyOf(personId)
    const open = (await this.store.openRequests()).find((request) => request.personId === personId)
    if (open) await this.store.cancelRequest(open.id, personId)
  }

  private async exclusionOf(personId: string): Promise<{ report: string; case: string }> {
    const person = await this.personOrThrow(personId)
    return { report: this.excludedIndex(personId), case: this.caseIndex(person.workEmail) }
  }

  async pendingGrants(viewer: Viewer) {
    this.requireRecipient(viewer)
    const mine = await this.store.keyOf(viewer.personId)
    if (!mine) return { keyId: null, grants: [] }
    const grants: {
      subject: SealSubject
      viewerEnvelope: string
      target: { kind: 'recipient' | 'recovery' | 'reporter'; id: string; publicKey: string }
    }[] = []
    const take = (
      items: PendingItem[],
      target: (
        item: PendingItem,
      ) => { kind: 'recipient' | 'recovery' | 'reporter'; id: string; publicKey: string } | null,
    ) => {
      for (const item of items) {
        const resolved = target(item)
        if (resolved)
          grants.push({ subject: item.subject, viewerEnvelope: item.viewerWrapped, target: resolved })
      }
    }
    for (const other of await this.recipientKeys()) {
      if (other.id === mine.id || grants.length >= GRANT_BATCH) continue
      const items = await this.store.pending(
        mine.id,
        { kind: 'recipient', id: other.id },
        await this.exclusionOf(other.personId),
        GRANT_BATCH - grants.length,
      )
      take(items, () => ({ kind: 'recipient', id: other.id, publicKey: other.publicKey }))
    }
    const recovery = await this.store.activeRecoveryKey()
    if (recovery && grants.length < GRANT_BATCH) {
      const items = await this.store.pending(
        mine.id,
        { kind: 'recovery', id: recovery.id },
        null,
        GRANT_BATCH - grants.length,
      )
      take(items, () => ({ kind: 'recovery', id: recovery.id, publicKey: recovery.publicKey }))
    }
    if (grants.length < GRANT_BATCH) {
      const items = await this.store.pending(
        mine.id,
        { kind: 'reporter', id: '' },
        null,
        GRANT_BATCH - grants.length,
      )
      const reporters = await this.store.reporterKeys(
        items.map((item) => item.reportId).filter((id): id is string => id !== null),
      )
      take(items, (item) => {
        const publicKey = item.reportId ? reporters.get(item.reportId) : undefined
        return item.reportId && publicKey ? { kind: 'reporter', id: item.reportId, publicKey } : null
      })
    }
    return { keyId: mine.id, grants }
  }

  async postGrants(viewer: Viewer, body: unknown) {
    this.requireRecipient(viewer)
    const { grants } = grantsSchema.parse(body)
    const mine = await this.store.keyOf(viewer.personId)
    if (!mine) throw new ListeningError('no_key', 'register a key first')
    const rows: EnvelopeRow[] = []
    let skipped = 0
    const recovery = await this.store.activeRecoveryKey()
    const people = new Map((await this.deps.core.listPeople()).map((person) => [person.id, person]))
    const currentIds = await this.currentRecipientIds()
    for (const grant of grants) {
      const subject = grant.subject
      if (!(await this.store.envelopeOf(subject, 'recipient', mine.id)))
        throw new ListeningError('forbidden', 'the viewer holds no envelope for this item')
      const item = await this.store.item(subject)
      if (!item) throw new ListeningError('not_found', 'item not found')
      const target = grant.target
      if (target.kind === 'recipient') {
        const key = await this.store.keyById(target.id)
        if (!key || key.publicKey !== target.publicKey || !currentIds.has(key.personId)) {
          skipped++
          continue
        }
        const person = people.get(key.personId)
        const index = usesCaseIndex(subject.kind)
          ? this.caseIndex(person?.workEmail ?? '')
          : this.excludedIndex(key.personId)
        if (!person || item.excluded.includes(index))
          throw new ListeningError('forbidden', 'the target must not read this item')
      } else if (target.kind === 'recovery') {
        if (!recovery || recovery.id !== target.id || recovery.publicKey !== target.publicKey) {
          skipped++
          continue
        }
      } else {
        const stored = item.reportId
          ? (await this.store.reporterKeys([item.reportId])).get(item.reportId)
          : undefined
        if (!item.reporterReads || item.reportId !== target.id)
          throw new ListeningError('forbidden', 'the reporter does not read this item')
        if (stored !== target.publicKey) {
          skipped++
          continue
        }
      }
      rows.push({ ...subject, holderKind: target.kind, holderId: target.id, wrapped: grant.wrapped })
    }
    const created = await this.store.insertEnvelopes(rows)
    return { created, skipped: skipped + (rows.length - created) }
  }

  async recovery(viewer: Viewer) {
    const holder = await this.store.recoveryHolder()
    const isHolder = holder?.personId === viewer.personId
    const canManage = manages(viewer)
    if (!canManage && !isHolder && !viewer.roles.includes(LISTENING_ROLE))
      throw new ListeningError('forbidden', 'the viewer does not follow the listening channel')
    const [key, people, open] = await Promise.all([
      this.store.activeRecoveryKey(),
      this.deps.core.listPeople(),
      isHolder ? this.store.openRequests() : Promise.resolve([] as RecoveryRequestRow[]),
    ])
    const byId = new Map(people.map((person) => [person.id, person]))
    return {
      holder: holder ? brief(byId.get(holder.personId)) : null,
      canManage,
      isHolder,
      key: key ? this.recoveryKeyView(key) : null,
      requests: open.map((request) => ({
        id: request.id,
        person: brief(byId.get(request.personId)),
        keyId: request.keyId,
        publicKey: request.publicKey,
        fingerprint: fingerprint(fromBase64Url(request.publicKey)),
        device: request.device,
        createdAt: request.createdAt,
      })),
    }
  }

  private recoveryKeyView(key: RecoveryKeyRow) {
    return {
      id: key.id,
      publicKey: key.publicKey,
      fingerprint: fingerprint(fromBase64Url(key.publicKey)),
      uses: key.uses,
      createdAt: key.createdAt,
    }
  }

  async setRecoveryHolder(viewer: Viewer, body: unknown) {
    if (!manages(viewer))
      throw new ListeningError('forbidden', 'only the people team sets the recovery holder')
    const { personId } = z.object({ personId: z.uuid() }).parse(body)
    const person = await this.personOrThrow(personId)
    if (person.status === 'offboarded') throw new ListeningError('not_found', 'person not found')
    if (await this.store.setRecoveryHolder(personId, viewer.personId)) {
      await this.tellRecipients(listeningText.recoveryHolderChanged(displayName(person)), [person])
      await this.deps.notify(person, listeningText.nowRecoveryHolder(this.url('/listening')))
    }
    return this.recovery(viewer)
  }

  private async requireHolder(viewer: Viewer): Promise<Person> {
    const holder = await this.store.recoveryHolder()
    if (!holder || holder.personId !== viewer.personId)
      throw new ListeningError('forbidden', 'only the recovery holder does this')
    return this.personOrThrow(holder.personId)
  }

  async registerRecoveryKey(viewer: Viewer, body: unknown) {
    const holder = await this.requireHolder(viewer)
    const { publicKey } = z.object({ publicKey: publicKeyText }).parse(body)
    await this.store.registerRecoveryKey({ id: randomUUID(), holderId: holder.id, publicKey })
    await this.tellRecipients(
      listeningText.recoveryKeyChanged(displayName(holder), fingerprint(fromBase64Url(publicKey))),
      [holder],
    )
    return this.recovery(viewer)
  }

  async requestRecovery(viewer: Viewer, body: unknown) {
    this.requireRecipient(viewer)
    const input = recoveryRequestSchema.parse(body)
    const [recovery, holder] = await Promise.all([
      this.store.activeRecoveryKey(),
      this.store.recoveryHolder(),
    ])
    if (!recovery || !holder) throw new ListeningError('invalid_state', 'there is no recovery key')
    if (await this.store.keyById(input.keyId))
      throw new ListeningError('invalid_state', 'the key id is taken')
    await this.store.createRequest({
      id: randomUUID(),
      personId: viewer.personId,
      keyId: input.keyId,
      publicKey: input.publicKey,
      wrap: input.wrap,
      device: input.device ?? null,
    })
    const person = await this.personOrThrow(viewer.personId)
    await this.tellRecipients(
      listeningText.recoveryRequested(displayName(person), fingerprint(fromBase64Url(input.publicKey))),
      [await this.deps.core.getPerson(holder.personId)],
    )
    return this.status(viewer)
  }

  async cancelRecovery(viewer: Viewer, requestId: string) {
    const request = await this.store.request(requestId)
    if (request?.status === 'open' && request.personId !== viewer.personId)
      return this.declineRecovery(viewer, request)
    this.requireRecipient(viewer)
    if (!(await this.store.cancelRequest(requestId, viewer.personId)))
      throw new ListeningError('not_found', 'request not found')
    return this.status(viewer)
  }

  private async declineRecovery(viewer: Viewer, request: RecoveryRequestRow) {
    const holder = await this.requireHolder(viewer)
    if (!(await this.store.cancelRequest(request.id, request.personId)))
      throw new ListeningError('not_found', 'request not found')
    const requester = await this.deps.core.getPerson(request.personId)
    if (requester) await this.deps.notify(requester, listeningText.recoveryDeclined(displayName(holder)))
    return this.recovery(viewer)
  }

  private async openRequestFor(viewer: Viewer, requestId: string) {
    await this.requireHolder(viewer)
    const [request, recovery] = await Promise.all([
      this.store.request(requestId),
      this.store.activeRecoveryKey(),
    ])
    if (request?.status !== 'open') throw new ListeningError('not_found', 'request not found')
    if (!recovery) throw new ListeningError('invalid_state', 'there is no recovery key')
    if (!(await this.currentRecipientIds()).has(request.personId))
      throw new ListeningError('invalid_state', 'the person no longer receives reports')
    return { request, recovery }
  }

  async recoveryMaterial(viewer: Viewer, requestId: string) {
    const { request, recovery } = await this.openRequestFor(viewer, requestId)
    const person = await this.personOrThrow(request.personId)
    const items = await this.store.missingFor(
      { kind: 'recovery', id: recovery.id },
      { kind: 'recipient', id: request.keyId },
      await this.exclusionOf(request.personId),
      GRANT_BATCH,
    )
    return {
      request: {
        id: request.id,
        person: brief(person),
        keyId: request.keyId,
        publicKey: request.publicKey,
        fingerprint: fingerprint(fromBase64Url(request.publicKey)),
      },
      recoveryKeyId: recovery.id,
      items: items.map((item) => ({ subject: item.subject, wrapped: item.viewerWrapped })),
    }
  }

  async postRecovered(viewer: Viewer, requestId: string, body: unknown) {
    const { request, recovery } = await this.openRequestFor(viewer, requestId)
    const { envelopes } = recoveredSchema.parse(body)
    const exclusion = await this.exclusionOf(request.personId)
    const rows: EnvelopeRow[] = []
    for (const envelope of envelopes) {
      const item = await this.store.item(envelope.subject)
      if (!item) throw new ListeningError('not_found', 'item not found')
      if (!(await this.store.envelopeOf(envelope.subject, 'recovery', recovery.id)))
        throw new ListeningError('forbidden', 'the recovery key holds no envelope for this item')
      const index = usesCaseIndex(envelope.subject.kind) ? exclusion.case : exclusion.report
      if (item.excluded.includes(index))
        throw new ListeningError('forbidden', 'the person must not read this item')
      rows.push({
        ...envelope.subject,
        holderKind: 'recipient',
        holderId: request.keyId,
        wrapped: envelope.wrapped,
      })
    }
    return { created: await this.store.insertEnvelopes(rows) }
  }

  async completeRecovery(viewer: Viewer, requestId: string) {
    const { request, recovery } = await this.openRequestFor(viewer, requestId)
    const missing = await this.store.missingFor(
      { kind: 'recovery', id: recovery.id },
      { kind: 'recipient', id: request.keyId },
      await this.exclusionOf(request.personId),
      1,
    )
    if (missing.length > 0) throw new ListeningError('invalid_state', 'some items are not re-wrapped yet')
    if (!(await this.store.completeRequest(request, randomUUID(), recovery.id)))
      throw new ListeningError('invalid_state', 'the request is closed')
    const [person, holder] = await Promise.all([
      this.personOrThrow(request.personId),
      this.personOrThrow(viewer.personId),
    ])
    await this.tellRecipients(
      listeningText.recoveryUsed(
        displayName(person),
        displayName(holder),
        fingerprint(fromBase64Url(request.publicKey)),
      ),
      [person, holder],
    )
    return this.recovery(viewer)
  }

  keyFingerprint(publicKey: string): string {
    return fingerprint(fromBase64Url(publicKey))
  }

  encodePublicKey(publicKey: Uint8Array): string {
    return toBase64Url(publicKey)
  }
}
