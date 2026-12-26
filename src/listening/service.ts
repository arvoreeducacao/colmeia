import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { canRead } from '../core/policy.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Role, Viewer } from '../core/types.js'
import {
  envelopeSchema,
  isSealedText,
  openFor,
  type SealSubject,
  sealFor,
  toBase64Url,
} from '../e2e/index.js'
import { localDate } from '../flows/engine.js'
import type { ReadAudit, Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import type { HandlerResult } from '../slack/door.js'
import type { SlackThreads } from '../slack/threads.js'
import type { SlackDirect } from '../slack/web-api.js'
import { type E2eStore, type EnvelopeRow, envelopeRows, subjectKey } from './e2e-store.js'
import { ListeningError } from './errors.js'
import { type HolderSet, holdersOf, type ListeningKeys, wrappedText } from './keys.js'
import {
  accessHash,
  findCodes,
  INTAKE_DAYS,
  type Intake,
  intakeSchema,
  MAX_MESSAGE_LENGTH,
  MAX_REPORT_LENGTH,
  messageInputSchema,
  newKey,
  newProtocol,
  type ReportChannel,
  reportText,
  sameHash,
  statusInputSchema,
} from './model.js'
import { createNotifier, type Notifier } from './notify.js'
import {
  adminsFrom,
  type RecipientRequest,
  type RecipientRequests,
  type RequestKind,
} from './recipient-requests.js'
import { type FollowView, followMessage, intakeMessage, LISTENING_PREFIX, listeningText } from './slack.js'
import type { ListeningStore, MessageRow, ReportRow } from './store.js'

export { ListeningError, type ListeningErrorCode } from './errors.js'

type RecipientRole = Extract<Role, 'listening_recipient'>

export type RecipientRoles = {
  grantRole(personId: string, role: RecipientRole): Promise<boolean>
  revokeRole(personId: string, role: RecipientRole): Promise<boolean>
  holders(role: RecipientRole | 'admin'): Promise<string[]>
}

export type ListeningSlack = { direct: SlackDirect; threads: Pick<SlackThreads, 'unlink'> }

export type ListeningDeps = {
  store: ListeningStore
  requests: RecipientRequests
  e2e: E2eStore
  keys: ListeningKeys
  core: CoreStore
  vault: FieldVault
  audit: ReadAudit
  roles: RecipientRoles
  slack?: ListeningSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

const MAX_SEALED_MESSAGE_LENGTH = 40_000
const CONTEXT_FIELD_PREFIX = 'involved:'

const sealedReplySchema = z.object({
  id: z.uuid(),
  sealed: z.string().max(MAX_SEALED_MESSAGE_LENGTH),
  envelopes: z.array(envelopeSchema).min(1).max(100),
  reporterPersonId: z.uuid().optional(),
})

const ROLE: RecipientRole = 'listening_recipient'
const CONTENT_FIELD = 'listening_report'
const REPORTER_FIELD = 'listening_reporter'
const MESSAGE_FIELD = 'listening_message'
const INTAKE_FIELD = 'listening_intake'
const EXCLUDED_INDEX = 'listening_excluded'
const AGENT = 'listening'
const agentReader = (purpose: string): Reader => ({ agent: AGENT, purpose })
const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)
const displayName = (person: Pick<Person, 'name' | 'preferredName'>) => person.preferredName ?? person.name
const brief = (person: Person | undefined) => (person ? { id: person.id, name: person.name } : null)

export type Submission = {
  text: string
  excluded: readonly string[]
  channel: ReportChannel
  reporterId: string | null
}

const requestTexts = {
  recipient: {
    asked: listeningText.recipientAsked,
    askedAdmins: listeningText.recipientAskedAdmins,
    halfApproved: listeningText.recipientHalfApproved,
    refused: listeningText.recipientRefused,
  },
  recovery_holder: {
    asked: listeningText.holderAsked,
    askedAdmins: listeningText.holderAskedAdmins,
    halfApproved: listeningText.holderHalfApproved,
    refused: listeningText.holderRefused,
  },
}

const othersWhoReceive = (recipients: readonly Person[], personId: string) =>
  recipients.filter((recipient) => recipient.id !== personId).length

export class ListeningService {
  private readonly now: () => Date
  private readonly timeZone: string
  private cleaner: NodeJS.Timeout | null = null
  private converter: NodeJS.Timeout | null = null
  private converting = false
  private readonly notify: Notifier

  constructor(private readonly deps: ListeningDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
    this.notify = createNotifier(deps.slack?.direct)
  }

  private reportSubject(reportId: string): SealSubject {
    return { kind: 'report', id: reportId, field: 'content' }
  }

  private identitySubject(reportId: string): SealSubject {
    return { kind: 'report', id: reportId, field: 'reporter' }
  }

  private messageSubject(messageId: string): SealSubject {
    return { kind: 'message', id: messageId, field: 'text' }
  }

  private contentRef(reportId: string): SealedRef {
    return { subject: { kind: 'report', id: reportId }, field: CONTENT_FIELD, tier: 'listening' }
  }

  private reporterRef(reportId: string): SealedRef {
    return { subject: { kind: 'report', id: reportId }, field: REPORTER_FIELD, tier: 'listening' }
  }

  private messageRef(reportId: string, messageId: string): SealedRef {
    return {
      subject: { kind: 'report', id: reportId },
      field: MESSAGE_FIELD,
      tier: 'listening',
      scope: messageId,
    }
  }

  private intakeRef(intakeId: string): SealedRef {
    return { subject: { kind: 'report', id: intakeId }, field: INTAKE_FIELD, tier: 'listening' }
  }

  private base(): string {
    return this.deps.baseUrl.replace(/\/$/, '')
  }

  pageUrl(): string {
    return `${this.base()}/public/listening`
  }

  private reportUrl(id: string): string {
    return `${this.base()}/listening/reports/${id}`
  }

  private excludedIndex(personId: string): string {
    return this.deps.vault.index(EXCLUDED_INDEX, personId)
  }

  private isRecipient(viewer: Viewer, reportId: string): boolean {
    return canRead(viewer, reportId, 'listening', new Map())
  }

  private mayRead(viewer: Viewer, report: ReportRow): boolean {
    return (
      this.isRecipient(viewer, report.id) && !report.excluded.includes(this.excludedIndex(viewer.personId))
    )
  }

  async recipientPeople(): Promise<Person[]> {
    const ids = new Set(await this.deps.roles.holders(ROLE))
    const people = await this.deps.core.listPeople()
    return people
      .filter((person) => ids.has(person.id) && person.status !== 'offboarded')
      .sort((a, b) => displayName(a).localeCompare(displayName(b)))
  }

  async recipientChoices(): Promise<{ id: string; name: string }[]> {
    return (await this.recipientPeople()).map((person) => ({ id: person.id, name: displayName(person) }))
  }

  private direct(person: Person | undefined, text: string): Promise<void> {
    return this.notify(person, text)
  }

  private async tellRecipients(report: ReportRow, text: string, except?: string): Promise<void> {
    for (const person of await this.recipientPeople()) {
      if (person.id === except || report.excluded.includes(this.excludedIndex(person.id))) continue
      await this.direct(person, text)
    }
  }

  async submit(input: Submission): Promise<{ report: ReportRow; key: string }> {
    const text = reportText.parse(input.text)
    const recipients = await this.recipientPeople()
    if (recipients.length === 0) throw new ListeningError('no_recipients', 'nobody receives reports yet')
    const known = new Set(recipients.map((person) => person.id))
    const excluded = [...new Set(input.excluded)].filter((id) => known.has(id))
    if (excluded.length >= recipients.length)
      throw new ListeningError('invalid_input', 'at least one recipient must read the report')
    const id = randomUUID()
    const excludedIndexes = excluded.map((personId) => this.excludedIndex(personId))
    const holderSet = await this.deps.keys.holderSet({
      id,
      excluded: excludedIndexes,
      reporterPublicKey: null,
    })
    const sealedEnd = holderSet.recipients.length > 0
    const legacyContent = sealedEnd ? null : await this.deps.vault.seal(this.contentRef(id), text)
    const legacyReporter =
      !sealedEnd && input.reporterId
        ? await this.deps.vault.seal(this.reporterRef(id), input.reporterId)
        : null
    for (let attempt = 0; attempt < 5; attempt++) {
      const protocol = newProtocol()
      const key = newKey()
      let content = legacyContent
      let reporter = legacyReporter
      let reporterPublicKey: string | null = null
      let envelopes: EnvelopeRow[] = []
      if (sealedEnd) {
        const pair = await this.deps.keys.reporterKeyPair({ protocol, key })
        reporterPublicKey = toBase64Url(pair.publicKey)
        const set = { ...holderSet, reporter: { id, publicKey: reporterPublicKey } }
        const sealedContent = await sealFor(text, this.reportSubject(id), holdersOf(set, { reporter: true }))
        content = sealedContent.ciphertext
        envelopes = envelopeRows(this.reportSubject(id), sealedContent.envelopes)
        if (input.reporterId) {
          const sealedReporter = await sealFor(
            input.reporterId,
            this.identitySubject(id),
            holdersOf(set, { reporter: false }),
          )
          reporter = sealedReporter.ciphertext
          envelopes = [...envelopes, ...envelopeRows(this.identitySubject(id), sealedReporter.envelopes)]
        }
      }
      const report = await this.deps.store.createReport(
        {
          id,
          protocol,
          accessHash: accessHash(protocol, key),
          channel: input.channel,
          identified: reporter !== null,
          reporter,
          reporterPublicKey,
          content: content as string,
          excluded: excludedIndexes,
          receivedOn: localDate(this.now(), this.timeZone),
        },
        envelopes,
      )
      if (!report) continue
      await this.tellRecipients(report, listeningText.newReport(report.protocol, this.reportUrl(report.id)))
      return { report, key }
    }
    throw new Error('no free protocol for the report')
  }

  private async followView(
    report: ReportRow,
    access: { protocol: string; key: string },
  ): Promise<FollowView> {
    const reader = agentReader('reporter_follow_up')
    const messages = await this.deps.store.messages(report.id)
    const subjects = [
      this.reportSubject(report.id),
      ...messages.map((message) => this.messageSubject(message.id)),
    ]
    const values = [report.content, ...messages.map((message) => message.content)]
    let privateKey: Uint8Array | null = null
    let envelopes = new Map<string, string>()
    const needsKey =
      values.some((value) => isSealedText(value)) ||
      (!report.reporterPublicKey && (await this.deps.keys.recipientKeys()).length > 0)
    if (needsKey) {
      const pair = await this.deps.keys.reporterKeyPair(access)
      const encoded = toBase64Url(pair.publicKey)
      const stored =
        report.reporterPublicKey ??
        ((await this.deps.store.setReporterPublicKey(report.id, encoded)) ? encoded : null)
      if (stored === encoded) {
        privateKey = pair.privateKey
        envelopes = await this.deps.e2e.envelopesFor('reporter', report.id, subjects)
      }
    }
    const legacy = await this.deps.vault.read(
      reader,
      values.map((value, index) => {
        const ref =
          index === 0
            ? this.contentRef(report.id)
            : this.messageRef(report.id, (messages[index - 1] as { id: string }).id)
        return { ...ref, sealed: isSealedText(value) ? null : value }
      }),
    )
    const texts = await Promise.all(
      values.map(async (value, index) => {
        if (!isSealedText(value)) return legacy[index] ?? ''
        const subject = subjects[index] as SealSubject
        const envelope = envelopes.get(subjectKey(subject))
        if (!envelope || !privateKey) return listeningText.preparing
        try {
          return await openFor(value, envelope, subject, { kind: 'reporter', id: report.id }, privateKey)
        } catch {
          return listeningText.preparing
        }
      }),
    )
    return {
      protocol: report.protocol,
      status: report.status,
      receivedOn: report.receivedOn,
      content: texts[0] ?? '',
      messages: messages.map((message, index) => ({
        author: message.author,
        text: texts[index + 1] ?? '',
        at: message.createdAt,
      })),
    }
  }

  async follow(protocol: string, key: string): Promise<{ report: ReportRow; view: FollowView } | undefined> {
    const report = await this.deps.store.byProtocol(protocol)
    if (!report || !sameHash(report.accessHash, protocol, key)) return undefined
    return { report, view: await this.followView(report, { protocol, key }) }
  }

  async addReporterMessage(
    report: ReportRow,
    text: string,
    access: { protocol: string; key: string },
  ): Promise<void> {
    const parsed = messageInputSchema.parse({ text: text.trim().slice(0, MAX_MESSAGE_LENGTH) })
    const id = randomUUID()
    let reporterPublicKey = report.reporterPublicKey
    let set = await this.deps.keys.holderSet(report)
    if (set.recipients.length > 0 && !reporterPublicKey) {
      reporterPublicKey = toBase64Url((await this.deps.keys.reporterKeyPair(access)).publicKey)
      await this.deps.store.setReporterPublicKey(report.id, reporterPublicKey)
      set = { ...set, reporter: { id: report.id, publicKey: reporterPublicKey } }
    }
    if (set.recipients.length > 0) {
      const subject = this.messageSubject(id)
      const sealed = await sealFor(parsed.text, subject, holdersOf(set, { reporter: true }))
      await this.deps.store.addMessage(
        { id, reportId: report.id, author: 'reporter', authorId: null, content: sealed.ciphertext },
        envelopeRows(subject, sealed.envelopes),
      )
    } else {
      await this.deps.store.addMessage({
        id,
        reportId: report.id,
        author: 'reporter',
        authorId: null,
        content: await this.deps.vault.seal(this.messageRef(report.id, id), parsed.text),
      })
    }
    await this.deps.store.setStatus(report.id, 'in_review', ['closed'])
    await this.tellRecipients(report, listeningText.newMessage(report.protocol, this.reportUrl(report.id)))
  }

  private requireRecipientRole(viewer: Viewer): void {
    if (!viewer.roles.includes(ROLE)) throw new ListeningError('forbidden', 'only recipients read reports')
  }

  private async requireReport(viewer: Viewer, id: string, purpose: string): Promise<ReportRow> {
    const report = await this.deps.store.report(id)
    if (!report) throw new ListeningError('not_found', 'report not found')
    if (!this.mayRead(viewer, report)) {
      await this.deps.vault.denied({ personId: viewer.personId, purpose }, this.contentRef(report.id))
      throw new ListeningError('forbidden', 'the viewer does not read this report')
    }
    return report
  }

  async list(viewer: Viewer) {
    this.requireRecipientRole(viewer)
    const [reports, summaries] = await Promise.all([
      this.deps.store.reports(),
      this.deps.store.messageSummaries(),
    ])
    return reports
      .filter((report) => this.mayRead(viewer, report))
      .map((report) => {
        const summary = summaries.get(report.id)
        return {
          id: report.id,
          protocol: report.protocol,
          channel: report.channel,
          identified: report.identified,
          status: report.status,
          receivedOn: report.receivedOn,
          closedAt: report.closedAt,
          messages: summary?.count ?? 0,
          lastMessageAt: summary?.lastAt ?? null,
          lastMessageFrom: summary?.lastAuthor ?? null,
        }
      })
  }

  async detail(viewer: Viewer, id: string) {
    const report = await this.requireReport(viewer, id, 'listening_report')
    const reader: Reader = { personId: viewer.personId, purpose: 'listening_report' }
    const messages = await this.deps.store.messages(report.id)
    const legacyOnly = (value: string | null) => (value !== null && isSealedText(value) ? null : value)
    const [content, reporterId, ...texts] = await this.deps.vault.read(reader, [
      { ...this.contentRef(report.id), sealed: legacyOnly(report.content) },
      { ...this.reporterRef(report.id), sealed: legacyOnly(report.reporter) },
      ...messages.map((message) => ({
        ...this.messageRef(report.id, message.id),
        sealed: legacyOnly(message.content),
      })),
    ])
    const key = await this.deps.e2e.keyOf(viewer.personId)
    const subjects = [
      this.reportSubject(report.id),
      this.identitySubject(report.id),
      ...messages.map((message) => this.messageSubject(message.id)),
    ]
    const envelopes = key
      ? await this.deps.e2e.envelopesFor('recipient', key.id, subjects)
      : new Map<string, string>()
    const envelopeOf = (subject: SealSubject) => envelopes.get(subjectKey(subject)) ?? null
    if (isSealedText(report.content))
      await this.deps.audit.record([
        {
          reader,
          subject: { kind: 'report', id: report.id },
          field: CONTENT_FIELD,
          tier: 'listening',
          allowed: true,
        },
      ])
    const [people, openings, set, involved] = await Promise.all([
      this.deps.core.listPeople().then((list) => new Map(list.map((person) => [person.id, person]))),
      this.deps.audit.listForSubject({ kind: 'report', id: report.id }),
      this.deps.keys.holderSet(report),
      this.deps.store.involved(report.id),
    ])
    return {
      id: report.id,
      protocol: report.protocol,
      channel: report.channel,
      identified: report.identified,
      status: report.status,
      receivedOn: report.receivedOn,
      closedAt: report.closedAt,
      reporter: reporterId ? brief(people.get(reporterId)) : null,
      content: content ?? '',
      sealed: {
        content: isSealedText(report.content)
          ? { ciphertext: report.content, envelope: envelopeOf(this.reportSubject(report.id)) }
          : null,
        reporter:
          report.reporter && isSealedText(report.reporter)
            ? { ciphertext: report.reporter, envelope: envelopeOf(this.identitySubject(report.id)) }
            : null,
      },
      holders: { keyId: key?.id ?? null, ...set },
      involved: involved.flatMap((personId) => {
        const found = brief(people.get(personId))
        return found ? [found] : []
      }),
      messages: messages.map((message, index) => ({
        id: message.id,
        author: message.author,
        person: message.authorId ? brief(people.get(message.authorId)) : null,
        text: texts[index] ?? '',
        at: message.createdAt,
        sealed: isSealedText(message.content) ? message.content : null,
        envelope: isSealedText(message.content) ? envelopeOf(this.messageSubject(message.id)) : null,
      })),
      openings: openings
        .filter((row) => row.viewerId !== null)
        .map((row) => ({
          person: brief(people.get(row.viewerId as string)),
          about: row.field.startsWith(CONTEXT_FIELD_PREFIX)
            ? brief(people.get(row.field.slice(CONTEXT_FIELD_PREFIX.length)))
            : null,
          purpose: row.purpose,
          allowed: row.allowed,
          at: row.readAt,
        })),
    }
  }

  async people(viewer: Viewer) {
    this.requireRecipientRole(viewer)
    return (await this.deps.core.listPeople())
      .filter((person) => person.status !== 'offboarded')
      .map((person) => ({ id: person.id, name: displayName(person) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  private async involvedOf(reportId: string) {
    const people = new Map((await this.deps.core.listPeople()).map((person) => [person.id, person]))
    return (await this.deps.store.involved(reportId)).flatMap((personId) => {
      const found = brief(people.get(personId))
      return found ? [found] : []
    })
  }

  async addInvolved(viewer: Viewer, reportId: string, personId: string) {
    const report = await this.requireReport(viewer, reportId, 'listening_involved')
    const person = await this.deps.core.getPerson(personId)
    if (!person || person.status === 'offboarded') throw new ListeningError('not_found', 'person not found')
    await this.deps.store.addInvolved(report.id, person.id, viewer.personId)
    return { involved: await this.involvedOf(report.id) }
  }

  async removeInvolved(viewer: Viewer, reportId: string, personId: string) {
    const report = await this.requireReport(viewer, reportId, 'listening_involved')
    await this.deps.store.removeInvolved(report.id, personId)
    return { involved: await this.involvedOf(report.id) }
  }

  async reply(viewer: Viewer, id: string, body: unknown) {
    const report = await this.requireReport(viewer, id, 'listening_reply')
    const set = await this.deps.keys.holderSet(report)
    if (set.recipients.length > 0) return this.replySealed(viewer, report, set, body)
    const { text } = messageInputSchema.parse(body)
    const messageId = randomUUID()
    await this.deps.store.addMessage({
      id: messageId,
      reportId: report.id,
      author: 'recipient',
      authorId: viewer.personId,
      content: await this.deps.vault.seal(this.messageRef(report.id, messageId), text),
    })
    await this.deps.store.setStatus(report.id, 'in_review', ['received', 'closed'])
    if (report.reporter && !isSealedText(report.reporter)) {
      const reporterId = await this.deps.vault.readOne(agentReader('reporter_notice'), {
        ...this.reporterRef(report.id),
        sealed: report.reporter,
      })
      if (reporterId)
        await this.direct(await this.deps.core.getPerson(reporterId), listeningText.answered(report.protocol))
    }
    return this.detail(viewer, id)
  }

  private async replySealed(viewer: Viewer, report: ReportRow, set: HolderSet, body: unknown) {
    const parsed = sealedReplySchema.safeParse(body)
    if (!parsed.success)
      throw new ListeningError('sealed_required', 'the reply must be sealed in the browser')
    const input = parsed.data
    if (!(await this.deps.e2e.keyOf(viewer.personId)))
      throw new ListeningError('no_key', 'register a key first')
    if (!isSealedText(input.sealed)) throw new ListeningError('invalid_input', 'the reply is not sealed')
    const expected = new Set(
      holdersOf(set, { reporter: true }).map((holder) => `${holder.kind}:${holder.id}`),
    )
    const given = new Set(input.envelopes.map((envelope) => `${envelope.holderKind}:${envelope.holderId}`))
    if (
      given.size !== input.envelopes.length ||
      given.size !== expected.size ||
      [...given].some((holder) => !expected.has(holder))
    )
      throw new ListeningError('holders_changed', 'the readers of this report changed, load it again')
    for (const envelope of input.envelopes) wrappedText.parse(envelope.wrapped)
    if (await this.deps.store.message(input.id)) throw new ListeningError('invalid_input', 'message id taken')
    await this.deps.store.addMessage(
      {
        id: input.id,
        reportId: report.id,
        author: 'recipient',
        authorId: viewer.personId,
        content: input.sealed,
      },
      envelopeRows(this.messageSubject(input.id), input.envelopes),
    )
    await this.deps.store.setStatus(report.id, 'in_review', ['received', 'closed'])
    if (report.identified && input.reporterPersonId)
      await this.direct(
        await this.deps.core.getPerson(input.reporterPersonId),
        listeningText.answered(report.protocol),
      )
    return this.detail(viewer, report.id)
  }

  async setStatus(viewer: Viewer, id: string, body: unknown) {
    const report = await this.requireReport(viewer, id, 'listening_status')
    const { status } = statusInputSchema.parse(body)
    await this.deps.store.setStatus(report.id, status, ['received', 'in_review', 'closed'])
    return this.detail(viewer, id)
  }

  private requireManager(viewer: Viewer): void {
    if (!viewer.roles.some((role) => role === 'people_team' || role === 'admin'))
      throw new ListeningError('forbidden', 'only the people team sets who receives reports')
  }

  async recipients(viewer: Viewer) {
    const manager = viewer.roles.some((role) => role === 'people_team' || role === 'admin')
    if (!manager && !viewer.roles.includes(ROLE))
      throw new ListeningError('forbidden', 'the viewer does not follow the listening channel')
    const [recipients, changes, people, keys, requests] = await Promise.all([
      this.recipientPeople(),
      this.deps.store.recipientChanges(),
      this.deps.core.listPeople(),
      this.deps.e2e.keys(),
      this.deps.requests.open(),
    ])
    const byId = new Map(people.map((person) => [person.id, person]))
    const keyOf = new Map(keys.map((key) => [key.personId, key]))
    return {
      recipients: recipients.map((person) => ({
        ...brief(person),
        key: keyOf.has(person.id)
          ? {
              fingerprint: this.deps.keys.keyFingerprint(
                (keyOf.get(person.id) as { publicKey: string }).publicKey,
              ),
            }
          : null,
      })),
      changes: changes.map((change) => ({
        person: brief(byId.get(change.personId)),
        change: change.change,
        changedBy: brief(byId.get(change.changedBy)),
        approvedBy: change.approvedBy.map((id) => brief(byId.get(id))),
        changedAt: change.changedAt,
      })),
      requests: requests.map((request) => ({
        id: request.id,
        kind: request.kind,
        person: brief(byId.get(request.personId)),
        requestedBy: brief(byId.get(request.requestedBy)),
        createdAt: request.createdAt,
        approvals: request.approvals.map((id) => brief(byId.get(id))),
        adminsFrom:
          othersWhoReceive(recipients, request.personId) === 0 ? null : adminsFrom(request).toISOString(),
        canApprove: this.approvalPath(viewer, request, recipients) !== null,
        canRefuse: viewer.roles.includes(ROLE),
        canCancel: manager,
      })),
      canManage: manager,
      addsDirectly: manager && viewer.roles.includes(ROLE),
    }
  }

  private approvalPath(
    viewer: Viewer,
    request: RecipientRequest,
    recipients: readonly Person[],
  ): 'recipient' | 'admin' | null {
    if (viewer.personId === request.personId) return null
    if (viewer.roles.includes(ROLE)) return 'recipient'
    if (!viewer.roles.includes('admin') || request.approvals.includes(viewer.personId)) return null
    if (othersWhoReceive(recipients, request.personId) > 0 && this.now() < adminsFrom(request)) return null
    return 'admin'
  }

  private async personForList(personId: string): Promise<Person> {
    const person = await this.deps.core.getPerson(personId)
    if (!person || person.status === 'offboarded') throw new ListeningError('not_found', 'person not found')
    return person
  }

  private async tellAbout(text: string, except: readonly string[], admins: boolean): Promise<void> {
    const recipients = await this.recipientPeople()
    const ids = new Set(recipients.map((person) => person.id))
    if (admins || recipients.length === 0)
      for (const id of await this.deps.roles.holders('admin')) ids.add(id)
    for (const id of except) ids.delete(id)
    for (const id of ids) await this.direct(await this.deps.core.getPerson(id), text)
  }

  private listUrl(): string {
    return `${this.base()}/settings/listening`
  }

  private async namesOf(ids: readonly string[]): Promise<string[]> {
    const people = await Promise.all(ids.map((id) => this.deps.core.getPerson(id)))
    return people.flatMap((person) => (person ? [displayName(person)] : []))
  }

  private async settle(kind: RequestKind, person: Person, askedBy: string, approvedBy: string[]) {
    if (kind === 'recipient') return this.enter(person, askedBy, approvedBy)
    return this.deps.keys.changeRecoveryHolder(person, askedBy, await this.namesOf(approvedBy))
  }

  private async enter(person: Person, changedBy: string, approvedBy: string[]): Promise<void> {
    if (!(await this.deps.roles.grantRole(person.id, ROLE))) return
    await this.deps.store.recordRecipientChange({
      id: randomUUID(),
      personId: person.id,
      change: 'added',
      changedBy,
      approvedBy,
    })
    await this.direct(person, listeningText.nowRecipient(`${this.base()}/listening`))
    const approvers = await this.namesOf(approvedBy)
    await this.tellAbout(
      listeningText.recipientEntered(displayName(person), approvers),
      [person.id],
      approvedBy.length > 1,
    )
  }

  async addRecipient(viewer: Viewer, personId: string) {
    this.requireManager(viewer)
    const person = await this.personForList(personId)
    const recipients = await this.recipientPeople()
    if (!recipients.some((recipient) => recipient.id === personId))
      await this.ask(viewer, 'recipient', person, recipients)
    return this.recipients(viewer)
  }

  async askRecoveryHolder(viewer: Viewer, body: unknown) {
    this.requireManager(viewer)
    const { personId } = z.object({ personId: z.uuid() }).parse(body)
    const person = await this.personForList(personId)
    if ((await this.deps.e2e.recoveryHolder())?.personId !== personId)
      await this.ask(viewer, 'recovery_holder', person, await this.recipientPeople())
    return this.deps.keys.recovery(viewer)
  }

  private async ask(
    viewer: Viewer,
    kind: RequestKind,
    person: Person,
    recipients: readonly Person[],
  ): Promise<void> {
    const waiting = (await this.deps.requests.open()).find(
      (request) => request.kind === kind && request.personId === person.id,
    )
    if (viewer.roles.includes(ROLE) && viewer.personId !== person.id) {
      if (waiting) await this.approveRecipient(viewer, waiting.id)
      else await this.settle(kind, person, viewer.personId, [viewer.personId])
      return
    }
    if (waiting || !(await this.deps.requests.create(kind, person.id, viewer.personId, this.now()))) return
    const [requester = ''] = await this.namesOf([viewer.personId])
    const texts = requestTexts[kind]
    const onlyAdmins = othersWhoReceive(recipients, person.id) === 0
    await this.tellAbout(
      (onlyAdmins ? texts.askedAdmins : texts.asked)(requester, displayName(person), this.listUrl()),
      [viewer.personId, person.id],
      onlyAdmins,
    )
  }

  private async requireRequest(id: string): Promise<RecipientRequest> {
    const request = await this.deps.requests.find(id)
    if (!request) throw new ListeningError('not_found', 'request not found')
    return request
  }

  async approveRecipient(viewer: Viewer, requestId: string) {
    const request = await this.requireRequest(requestId)
    const recipients = await this.recipientPeople()
    const path = this.approvalPath(viewer, request, recipients)
    if (!path) throw new ListeningError('forbidden', 'the viewer does not approve this request')
    const person = await this.personForList(request.personId)
    if (path === 'recipient') {
      if (!(await this.deps.requests.close(requestId, 'approved', viewer.personId, this.now())))
        throw new ListeningError('invalid_state', 'the request is closed')
      await this.settle(request.kind, person, request.requestedBy, [viewer.personId])
      return this.recipients(viewer)
    }
    const admins = (await this.deps.roles.holders('admin')).filter((id) => id !== request.personId)
    const result = await this.deps.requests.approveAsAdmin(requestId, viewer.personId, admins, this.now())
    if (!result) throw new ListeningError('invalid_state', 'the request is closed')
    if (result.approved) await this.settle(request.kind, person, request.requestedBy, result.approvals)
    else {
      const [admin = ''] = await this.namesOf([viewer.personId])
      await this.tellAbout(
        requestTexts[request.kind].halfApproved(admin, displayName(person), this.listUrl()),
        [viewer.personId, person.id],
        true,
      )
    }
    return this.recipients(viewer)
  }

  async closeRecipientRequest(viewer: Viewer, requestId: string) {
    const refuses = viewer.roles.includes(ROLE)
    if (!refuses) this.requireManager(viewer)
    const request = await this.requireRequest(requestId)
    const closed = await this.deps.requests.close(
      requestId,
      refuses ? 'refused' : 'cancelled',
      viewer.personId,
      this.now(),
    )
    if (!closed) throw new ListeningError('invalid_state', 'the request is closed')
    if (request.requestedBy !== viewer.personId) {
      const [person, requester] = await Promise.all([
        this.deps.core.getPerson(request.personId),
        this.deps.core.getPerson(request.requestedBy),
      ])
      if (person) await this.direct(requester, requestTexts[request.kind].refused(displayName(person)))
    }
    return this.recipients(viewer)
  }

  async removeRecipient(viewer: Viewer, personId: string) {
    this.requireManager(viewer)
    const person = await this.personForList(personId)
    if (await this.deps.roles.revokeRole(personId, ROLE)) {
      await this.deps.keys.dropRecipient(personId)
      await this.deps.store.recordRecipientChange({
        id: randomUUID(),
        personId,
        change: 'removed',
        changedBy: viewer.personId,
        approvedBy: [],
      })
      await this.direct(person, listeningText.noLongerRecipient)
      for (const other of await this.recipientPeople())
        await this.direct(other, listeningText.recipientLeft(displayName(person)))
    }
    return this.recipients(viewer)
  }

  private async openIntake(intakeId: string): Promise<Intake | undefined> {
    const row = await this.deps.store.intake(intakeId)
    if (!row) return undefined
    const value = await this.deps.vault.readOne(agentReader('listening_intake'), {
      ...this.intakeRef(intakeId),
      sealed: row.content,
    })
    const parsed = intakeSchema.safeParse(JSON.parse(value ?? '{}'))
    return parsed.success ? parsed.data : undefined
  }

  private async saveIntake(intakeId: string, intake: Intake, create = false): Promise<void> {
    const sealed = await this.deps.vault.seal(this.intakeRef(intakeId), JSON.stringify(intake))
    if (create) await this.deps.store.createIntake(intakeId, sealed, this.now())
    else await this.deps.store.updateIntake(intakeId, sealed)
  }

  async openPrivate(slackUser: string): Promise<{ channel: string; ts: string }> {
    if (!this.deps.slack) throw new Error('listening has no Slack connection')
    return this.deps.slack.direct.direct(slackUser, { text: listeningText.onlyDirect })
  }

  async slackStart(_viewer: Viewer, text: string): Promise<HandlerResult & { subjectRef: string }> {
    const subjectRef = `${LISTENING_PREFIX}follow`
    const codes = findCodes(text)
    if (codes.protocol) {
      const report = await this.deps.store.byProtocol(codes.protocol)
      if (!report || !codes.key || !sameHash(report.accessHash, codes.protocol, codes.key))
        return { subjectRef, status: 'follow', forget: true, messages: [{ text: listeningText.notFound }] }
      const access = { protocol: codes.protocol, key: codes.key }
      const added = codes.rest.replace(/[^\p{L}\p{N}]/gu, '').length >= 12
      if (added) await this.addReporterMessage(report, codes.rest, access)
      const fresh = (await this.deps.store.report(report.id)) ?? report
      const view = await this.followView(fresh, access)
      return { subjectRef, status: 'follow', forget: true, messages: [followMessage(view, added)] }
    }
    const recipients = await this.recipientChoices()
    if (recipients.length === 0)
      return { subjectRef, status: 'closed', forget: true, messages: [{ text: listeningText.noRecipients }] }
    const intakeId = randomUUID()
    await this.saveIntake(intakeId, { text: text.slice(0, MAX_REPORT_LENGTH), excluded: [] }, true)
    const ref = `${LISTENING_PREFIX}${intakeId}`
    return {
      subjectRef: ref,
      status: 'drafting',
      messages: [intakeMessage(ref, recipients, [], this.pageUrl())],
    }
  }

  async slackReply(_viewer: Viewer, intakeId: string, text: string): Promise<HandlerResult> {
    const intake = await this.openIntake(intakeId)
    if (!intake) return { status: 'closed', forget: true, messages: [{ text: listeningText.expired }] }
    const combined = `${intake.text}\n\n${text.trim()}`.slice(0, MAX_REPORT_LENGTH)
    await this.saveIntake(intakeId, { ...intake, text: combined })
    return { status: 'drafting', messages: [{ text: listeningText.noted }] }
  }

  async slackChoose(viewer: Viewer, intakeId: string, choice: string): Promise<HandlerResult> {
    const intake = await this.openIntake(intakeId)
    if (!intake) return { status: 'closed', forget: true, messages: [{ text: listeningText.expired }] }
    const ref = `${LISTENING_PREFIX}${intakeId}`
    if (choice === 'cancel') {
      await this.deps.store.deleteIntake(intakeId)
      return { status: 'closed', forget: true, replace: { text: listeningText.cancelled }, messages: [] }
    }
    const recipients = await this.recipientChoices()
    if (choice.startsWith('exclude:')) {
      const personId = choice.slice('exclude:'.length)
      if (!recipients.some((recipient) => recipient.id === personId))
        return { status: 'drafting', messages: [] }
      const excluded = intake.excluded.includes(personId)
        ? intake.excluded.filter((id) => id !== personId)
        : [...intake.excluded, personId]
      if (
        excluded.filter((id) => recipients.some((recipient) => recipient.id === id)).length >=
        recipients.length
      )
        return { status: 'drafting', messages: [{ text: listeningText.keepOne }] }
      await this.saveIntake(intakeId, { ...intake, excluded })
      return {
        status: 'drafting',
        replace: intakeMessage(ref, recipients, excluded, this.pageUrl()),
        messages: [],
      }
    }
    if (choice !== 'anonymous' && choice !== 'identified') return { status: 'drafting', messages: [] }
    if (recipients.length === 0)
      return { status: 'closed', forget: true, messages: [{ text: listeningText.noRecipients }] }
    if (!(await this.deps.store.deleteIntake(intakeId)))
      return { status: 'closed', forget: true, messages: [{ text: listeningText.expired }] }
    try {
      const { report, key } = await this.submit({
        text: intake.text,
        excluded: intake.excluded,
        channel: 'slack',
        reporterId: choice === 'identified' ? viewer.personId : null,
      })
      return {
        status: 'sent',
        forget: true,
        replace: { text: listeningText.sentSummary },
        messages: [{ text: listeningText.sent(report.identified, report.protocol, key, this.pageUrl()) }],
      }
    } catch (error) {
      await this.saveIntake(intakeId, intake, true)
      if (error instanceof ListeningError && error.code === 'invalid_input')
        return { status: 'drafting', messages: [{ text: listeningText.keepOne }] }
      throw error
    }
  }

  async awaitingReply(intakeId: string): Promise<boolean> {
    return (await this.deps.store.intake(intakeId)) !== undefined
  }

  async dropStaleIntakes(): Promise<number> {
    const before = new Date(this.now().getTime() - INTAKE_DAYS * 24 * 60 * 60 * 1000)
    const dropped = await this.deps.store.deleteIntakesBefore(before)
    for (const id of dropped) await this.deps.slack?.threads.unlink(`${LISTENING_PREFIX}${id}`)
    return dropped.length
  }

  startCleaner(intervalMs = 60 * 60 * 1000): void {
    if (this.cleaner) return
    this.cleaner = setInterval(() => {
      this.dropStaleIntakes().catch((error: unknown) =>
        console.error('listening cleanup failed', shortError(error)),
      )
    }, intervalMs)
    this.cleaner.unref()
  }

  stopCleaner(): void {
    if (this.cleaner) clearInterval(this.cleaner)
    this.cleaner = null
    if (this.converter) clearInterval(this.converter)
    this.converter = null
  }

  startConverter(intervalMs = 60 * 1000): void {
    if (this.converter) return
    const run = () =>
      this.convertLegacy().catch((error: unknown) =>
        console.error('listening conversion failed', shortError(error)),
      )
    void run()
    this.converter = setInterval(run, intervalMs)
    this.converter.unref()
  }

  async convertLegacy(batch = 25): Promise<number> {
    if (this.converting) return 0
    this.converting = true
    try {
      if ((await this.deps.keys.recipientKeys()).length === 0) return 0
      let converted = 0
      for (const report of await this.deps.store.legacyReports(batch)) {
        if (await this.convertReport(report)) converted++
      }
      for (const message of await this.deps.store.legacyMessages(batch)) {
        if (await this.convertMessage(message)) converted++
      }
      return converted
    } finally {
      this.converting = false
    }
  }

  private async convertReport(report: ReportRow): Promise<boolean> {
    const set = await this.deps.keys.holderSet(report)
    if (set.recipients.length === 0) return false
    const reader = agentReader('listening_e2e_conversion')
    const contentLegacy = !isSealedText(report.content)
    const reporterLegacy = report.reporter !== null && !isSealedText(report.reporter)
    const [content, reporterId] = await this.deps.vault.read(reader, [
      { ...this.contentRef(report.id), sealed: contentLegacy ? report.content : null },
      { ...this.reporterRef(report.id), sealed: reporterLegacy ? report.reporter : null },
    ])
    let nextContent = report.content
    let nextReporter = report.reporter
    let envelopes: EnvelopeRow[] = []
    if (contentLegacy && content !== null) {
      const sealed = await sealFor(content, this.reportSubject(report.id), holdersOf(set, { reporter: true }))
      nextContent = sealed.ciphertext
      envelopes = envelopeRows(this.reportSubject(report.id), sealed.envelopes)
    }
    if (reporterLegacy && reporterId !== null) {
      const sealed = await sealFor(
        reporterId,
        this.identitySubject(report.id),
        holdersOf(set, { reporter: false }),
      )
      nextReporter = sealed.ciphertext
      envelopes = [...envelopes, ...envelopeRows(this.identitySubject(report.id), sealed.envelopes)]
    }
    if (nextContent === report.content && nextReporter === report.reporter) return false
    return this.deps.store.convertReport(
      report.id,
      { content: report.content, reporter: report.reporter },
      { content: nextContent, reporter: nextReporter },
      envelopes,
    )
  }

  private async convertMessage(message: MessageRow): Promise<boolean> {
    const report = await this.deps.store.report(message.reportId)
    if (!report) return false
    const set = await this.deps.keys.holderSet(report)
    if (set.recipients.length === 0) return false
    const text = await this.deps.vault.readOne(agentReader('listening_e2e_conversion'), {
      ...this.messageRef(report.id, message.id),
      sealed: message.content,
    })
    if (text === null) return false
    const subject = this.messageSubject(message.id)
    const sealed = await sealFor(text, subject, holdersOf(set, { reporter: true }))
    return this.deps.store.convertMessage(
      message.id,
      message.content,
      sealed.ciphertext,
      envelopeRows(subject, sealed.envelopes),
    )
  }
}
