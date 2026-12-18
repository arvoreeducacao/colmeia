import { randomUUID } from 'node:crypto'
import { canRead } from '../core/policy.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Role, Viewer } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import type { ReadAudit, Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import type { HandlerResult } from '../slack/door.js'
import type { SlackThreads } from '../slack/threads.js'
import type { SlackDirect } from '../slack/web-api.js'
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
import { type FollowView, followMessage, intakeMessage, LISTENING_PREFIX, listeningText } from './slack.js'
import type { ListeningStore, ReportRow } from './store.js'

export type ListeningErrorCode =
  'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input' | 'no_recipients'

export class ListeningError extends Error {
  constructor(
    readonly code: ListeningErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'ListeningError'
  }
}

type RecipientRole = Extract<Role, 'listening_recipient'>

export type RecipientRoles = {
  grantRole(personId: string, role: RecipientRole): Promise<boolean>
  revokeRole(personId: string, role: RecipientRole): Promise<boolean>
  holders(role: RecipientRole): Promise<string[]>
}

export type ListeningSlack = { direct: SlackDirect; threads: Pick<SlackThreads, 'unlink'> }

export type ListeningDeps = {
  store: ListeningStore
  core: CoreStore
  vault: FieldVault
  audit: ReadAudit
  roles: RecipientRoles
  passkeys?: { removeAll(personId: string): Promise<number> }
  slack?: ListeningSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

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

export class ListeningService {
  private readonly now: () => Date
  private readonly timeZone: string
  private cleaner: NodeJS.Timeout | null = null

  constructor(private readonly deps: ListeningDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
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

  private async direct(person: Person | undefined, text: string): Promise<void> {
    const { slack } = this.deps
    if (!slack || !person || person.status === 'offboarded') return
    try {
      const userId = await slack.direct.userByEmail(person.workEmail.toLowerCase())
      if (userId) await slack.direct.direct(userId, { text })
    } catch (error) {
      console.error('listening notice not sent', shortError(error))
    }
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
    const content = await this.deps.vault.seal(this.contentRef(id), text)
    const reporter = input.reporterId
      ? await this.deps.vault.seal(this.reporterRef(id), input.reporterId)
      : null
    for (let attempt = 0; attempt < 5; attempt++) {
      const protocol = newProtocol()
      const key = newKey()
      const report = await this.deps.store.createReport({
        id,
        protocol,
        accessHash: accessHash(protocol, key),
        channel: input.channel,
        identified: reporter !== null,
        reporter,
        content,
        excluded: excluded.map((personId) => this.excludedIndex(personId)),
        receivedOn: localDate(this.now(), this.timeZone),
      })
      if (!report) continue
      await this.tellRecipients(report, listeningText.newReport(report.protocol, this.reportUrl(report.id)))
      return { report, key }
    }
    throw new Error('no free protocol for the report')
  }

  private async view(report: ReportRow, reader: Reader): Promise<FollowView> {
    const messages = await this.deps.store.messages(report.id)
    const [content, ...texts] = await this.deps.vault.read(reader, [
      { ...this.contentRef(report.id), sealed: report.content },
      ...messages.map((message) => ({ ...this.messageRef(report.id, message.id), sealed: message.content })),
    ])
    return {
      protocol: report.protocol,
      status: report.status,
      receivedOn: report.receivedOn,
      content: content ?? '',
      messages: messages.map((message, index) => ({
        author: message.author,
        text: texts[index] ?? '',
        at: message.createdAt,
      })),
    }
  }

  async follow(protocol: string, key: string): Promise<{ report: ReportRow; view: FollowView } | undefined> {
    const report = await this.deps.store.byProtocol(protocol)
    if (!report || !sameHash(report.accessHash, protocol, key)) return undefined
    return { report, view: await this.view(report, agentReader('reporter_follow_up')) }
  }

  private async isReporter(viewer: Viewer, report: ReportRow): Promise<boolean> {
    if (!report.reporter) return false
    const reporter = await this.deps.vault.readOne(agentReader('reporter_check'), {
      ...this.reporterRef(report.id),
      sealed: report.reporter,
    })
    return reporter === viewer.personId
  }

  async addReporterMessage(report: ReportRow, text: string): Promise<void> {
    const parsed = messageInputSchema.parse({ text: text.trim().slice(0, MAX_MESSAGE_LENGTH) })
    const id = randomUUID()
    await this.deps.store.addMessage({
      id,
      reportId: report.id,
      author: 'reporter',
      authorId: null,
      content: await this.deps.vault.seal(this.messageRef(report.id, id), parsed.text),
    })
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
    const [content, reporterId, ...texts] = await this.deps.vault.read(reader, [
      { ...this.contentRef(report.id), sealed: report.content },
      { ...this.reporterRef(report.id), sealed: report.reporter },
      ...messages.map((message) => ({ ...this.messageRef(report.id, message.id), sealed: message.content })),
    ])
    const people = new Map((await this.deps.core.listPeople()).map((person) => [person.id, person]))
    const openings = await this.deps.audit.listForSubject({ kind: 'report', id: report.id })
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
      messages: messages.map((message, index) => ({
        id: message.id,
        author: message.author,
        person: message.authorId ? brief(people.get(message.authorId)) : null,
        text: texts[index] ?? '',
        at: message.createdAt,
      })),
      openings: openings
        .filter((row) => row.viewerId !== null)
        .map((row) => ({
          person: brief(people.get(row.viewerId as string)),
          purpose: row.purpose,
          allowed: row.allowed,
          at: row.readAt,
        })),
    }
  }

  async reply(viewer: Viewer, id: string, body: unknown) {
    const report = await this.requireReport(viewer, id, 'listening_reply')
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
    if (report.reporter) {
      const reporterId = await this.deps.vault.readOne(agentReader('reporter_notice'), {
        ...this.reporterRef(report.id),
        sealed: report.reporter,
      })
      if (reporterId)
        await this.direct(await this.deps.core.getPerson(reporterId), listeningText.answered(report.protocol))
    }
    return this.detail(viewer, id)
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
    const [recipients, changes, people] = await Promise.all([
      this.recipientPeople(),
      this.deps.store.recipientChanges(),
      this.deps.core.listPeople(),
    ])
    const byId = new Map(people.map((person) => [person.id, person]))
    return {
      recipients: recipients.map((person) => brief(person)),
      changes: changes.map((change) => ({
        person: brief(byId.get(change.personId)),
        change: change.change,
        changedBy: brief(byId.get(change.changedBy)),
        changedAt: change.changedAt,
      })),
      canManage: manager,
    }
  }

  private async changeRecipient(viewer: Viewer, personId: string, added: boolean) {
    this.requireManager(viewer)
    const person = await this.deps.core.getPerson(personId)
    if (!person || person.status === 'offboarded') throw new ListeningError('not_found', 'person not found')
    const changed = added
      ? await this.deps.roles.grantRole(personId, ROLE)
      : await this.deps.roles.revokeRole(personId, ROLE)
    if (changed) {
      await this.deps.store.recordRecipientChange({
        id: randomUUID(),
        personId,
        change: added ? 'added' : 'removed',
        changedBy: viewer.personId,
      })
      await this.direct(
        person,
        added ? listeningText.nowRecipient(`${this.base()}/listening`) : listeningText.noLongerRecipient,
      )
      await this.tellOtherRecipients(person, listeningText.recipientChanged(displayName(person), added))
      if (!added) await this.deps.passkeys?.removeAll(personId)
    }
    return this.recipients(viewer)
  }

  private async tellOtherRecipients(person: Person, text: string): Promise<void> {
    for (const other of await this.recipientPeople()) {
      if (other.id !== person.id) await this.direct(other, text)
    }
  }

  async passkeyChanged(personId: string, change: 'registered' | 'removed'): Promise<void> {
    const person = await this.deps.core.getPerson(personId)
    if (!person) return
    const registered = change === 'registered'
    await this.direct(person, registered ? listeningText.passkeyRegistered : listeningText.passkeyRemoved)
    await this.tellOtherRecipients(person, listeningText.passkeyChanged(displayName(person), registered))
  }

  addRecipient(viewer: Viewer, personId: string) {
    return this.changeRecipient(viewer, personId, true)
  }

  removeRecipient(viewer: Viewer, personId: string) {
    return this.changeRecipient(viewer, personId, false)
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

  async slackStart(viewer: Viewer, text: string): Promise<HandlerResult & { subjectRef: string }> {
    const subjectRef = `${LISTENING_PREFIX}follow`
    const codes = findCodes(text)
    if (codes.protocol) {
      const report = await this.deps.store.byProtocol(codes.protocol)
      const allowed =
        report &&
        (codes.key
          ? sameHash(report.accessHash, codes.protocol, codes.key)
          : await this.isReporter(viewer, report))
      if (!report || !allowed)
        return { subjectRef, status: 'follow', forget: true, messages: [{ text: listeningText.notFound }] }
      const added = codes.rest.replace(/[^\p{L}\p{N}]/gu, '').length >= 12
      if (added) await this.addReporterMessage(report, codes.rest)
      const fresh = (await this.deps.store.report(report.id)) ?? report
      const view = await this.view(fresh, agentReader('reporter_follow_up'))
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
  }
}
