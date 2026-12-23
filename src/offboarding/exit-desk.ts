import type { AccountCut } from '../access/index.js'
import { ExecutorFailure } from '../access/ports.js'
import { localDate, zonedTime } from '../admission/time.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import { type FlowEngine, FlowError } from '../flows/engine.js'
import type { ExitCuts, RefusedCut, WaitingCut } from './cutoff.js'
import type { FilesUsage, UsedFile } from './files.js'
import type { MailRoutes } from './mail-route.js'
import {
  type ConversationOutput,
  type CutLine,
  conversationOutputSchema,
  type ExitApproval,
  exitApprovalSchema,
  exitOutputSchema,
  filesAreSettled,
  suspendsNow,
} from './model.js'

const CONVERSATION = 'prepare_conversation'
const EXIT = 'draft_exit'
const TICK_MS = 60 * 1000
const CHECK_MS = 50 * 1000
const ASK_AFTER_MS = 10 * 60 * 1000
const MAIL_RETRY_MS = 5 * 60 * 1000
const MAIL_ATTEMPTS = 5
const VALID_MS = 24 * 60 * 60 * 1000
const RETRY_ASK_MS = 60 * 60 * 1000
const LIST_MS = 4 * 60 * 60 * 1000
const MORNING = '08:00'
export const maxRenewals = 2

export type ExitAsk = {
  requestId: string
  email: string
  name: string
  lastDay: string
  mailTo: string | null
  suspendNow: boolean
  again?: true
}

export type ExitAnswer = { status: ExitApproval['status']; approvedAt: string | null; link?: string | null }

export type ExitOutcome = { outcome: 'done' | 'absent' | 'needs_person'; detail: string | null }

export type ExitPowers = {
  open(ask: ExitAsk): Promise<ExitAnswer>
  files(requestId: string): Promise<UsedFile[]>
  closeSlack(requestId: string): Promise<ExitOutcome>
  routeMail(requestId: string): Promise<ExitOutcome>
  cancel(requestId: string): Promise<void>
}

export type ExitDeskDeps = {
  engine: FlowEngine
  core: CoreStore
  exits: ExitPowers
  mail: MailRoutes
  timeZone: string
  peopleTeam?: () => Promise<string[]>
  notify?: (personId: string, text: string) => Promise<unknown>
  linkTo?: (requestId: string) => string
  now?: () => Date
}

export const exitText = {
  refused: 'O time de Gente não deu o ok para a remoção automática. Encerre a conta no painel do Slack.',
  expired: 'O ok do time de Gente venceu. Encerre a conta no painel do Slack ou peça o ok de novo.',
  mailRefused: 'O time de Gente recusou o pedido de confirmação.',
  mailExpired: 'O pedido de ok venceu sem resposta. Suspenda a conta no Google ou peça o ok de novo.',
  failed: 'Não deu para concluir agora.',
  askedAgain: (name: string, missing: string) =>
    `*O ok da saída de ${name} venceu*\nA Colmeia pediu de novo no canal do time. Falta ${missing}.`,
  stopped: (name: string, missing: string) =>
    `*A Colmeia parou de pedir o ok da saída de ${name}*\nOs pedidos venceram sem resposta. Falta ${missing}. Peça o ok de novo no desligamento ou faça à mão.`,
  open: 'Abrir o desligamento',
}

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const withoutOk: readonly (string | null)[] = [exitText.refused, exitText.expired, exitText.mailExpired]
const stillOpen = (line: CutLine | undefined) => line?.state === 'pending' || line?.state === 'failed'

export function missingOf({ cutoff, mail, files, approval }: ConversationOutput): string[] {
  const google = cutoff?.lines.find((line) => line.system === 'google')
  const slack = cutoff?.lines.find((line) => line.system === 'slack')
  return [
    ...(google?.wait && stillOpen(google) ? ['suspender o e-mail'] : []),
    ...(stillOpen(slack) ? ['encerrar o Slack'] : []),
    ...(mail?.to && mail.state === 'asked' ? ['passar os e-mails'] : []),
    ...(!files && !approval?.approvedAt ? ['ler os arquivos do Drive'] : []),
  ]
}

const listed = (items: readonly string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

const isRefusal = (error: unknown, code: string) => error instanceof ExecutorFailure && error.code === code
const isFinal = (error: unknown): error is ExecutorFailure =>
  isRefusal(error, 'protected') || isRefusal(error, 'not_enabled')
const reasonOf = (error: unknown) => (error instanceof ExecutorFailure ? error.message : exitText.failed)
const messageOf = (error: unknown) => (error instanceof Error ? error.message : error)

type Found = { key: string; person: Person; output: ConversationOutput; suspendNow: boolean }

export class ExitDesk implements ExitCuts {
  private readonly checkedAt = new Map<string, number>()
  private readonly toCancel = new Set<string>()
  private readonly askAfter = new Map<string, number>()
  private readonly links = new Map<string, string>()
  private readonly lists = new Map<string, { at: number; files: UsedFile[] }>()
  private timer: NodeJS.Timeout | null = null
  private ticking = false

  constructor(private readonly deps: ExitDeskDeps) {}

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))()
  }

  start(intervalMs = TICK_MS): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), intervalMs)
    this.timer.unref()
    void this.tick()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      for (const requestId of this.toCancel) await this.cancel(requestId)
      await this.dropLists()
      for (const request of await this.deps.engine.openRequests('offboarding')) {
        if (request.status !== 'running') continue
        await this.follow(request.id).catch((error: unknown) => {
          console.error('exit not followed', messageOf(error))
        })
      }
    } catch (error) {
      console.error('exit tick failed', messageOf(error))
    } finally {
      this.ticking = false
    }
  }

  private async dropLists(): Promise<void> {
    for (const [id, list] of this.lists) {
      const output = this.now().getTime() - list.at < LIST_MS ? (await this.find(id))?.output : null
      if (!output || (output.files && filesAreSettled(output.files))) this.lists.delete(id)
    }
  }

  private async follow(requestId: string): Promise<void> {
    try {
      const approval = await this.sync(requestId)
      if (approval?.status === 'approved') await this.moveMail(requestId)
      if (approval?.status === 'expired') await this.askAgain(requestId)
    } catch (error) {
      if (!isFinal(error)) throw error
      const mail = await this.deps.mail.of(requestId)
      if (mail?.to && mail.state === 'asked')
        await this.deps.mail.leaveByHand(requestId, mail.to, error.message)
    }
  }

  async sync(
    requestId: string,
    options: { due?: boolean; renew?: boolean; renewals?: number } = {},
  ): Promise<ExitApproval | null> {
    const found = await this.find(requestId)
    if (!found?.output.cutoff) return null
    const { output, person, suspendNow } = found
    const { approval, mail, cutoff } = output
    if (approval?.status === 'refused' && !options.renew) return approval
    const now = this.now()
    const receiver = mail?.state === 'asked' ? mail.to : (approval?.mailTo ?? null)
    const changed =
      approval !== null &&
      (approval.mailTo !== receiver ||
        approval.suspendNow !== suspendNow ||
        (approval.lastDay !== null && approval.lastDay !== output.lastDay))
    if (changed && !options.renew) {
      if (missingOf(output).length === 0) return approval
      if (!options.due && !this.dayCame(output)) {
        this.lists.delete(requestId)
        if (approval.suspendNow) await this.deps.exits.cancel(requestId)
        await this.save(requestId, found.key, null)
        return null
      }
    }
    if (!approval) {
      const waited = now.getTime() - Date.parse(cutoff?.confirmedAt ?? '') >= ASK_AFTER_MS
      if (!options.due && ((!mail && !waited) || !this.dayCame(output))) return null
    } else if (!changed && !options.renew) {
      const old =
        approval.status === 'approved' &&
        now.getTime() - Date.parse(approval.approvedAt ?? approval.askedAt) >= VALID_MS &&
        missingOf(output).length > 0
      if (approval.status !== 'waiting_ok' && !old) return approval
      if (now.getTime() - (this.checkedAt.get(requestId) ?? 0) < CHECK_MS) return approval
    }
    const to = receiver ? await this.deps.core.getPerson(receiver) : null
    if (receiver && !to?.workEmail) throw new Error('who receives the mail has no work e-mail')
    const answer = await this.deps.exits.open({
      requestId,
      email: person.workEmail.trim().toLowerCase(),
      name: person.name,
      lastDay: output.lastDay,
      mailTo: to ? to.workEmail.trim().toLowerCase() : null,
      suspendNow,
      ...(options.renew ? { again: true } : {}),
    })
    this.checkedAt.set(requestId, now.getTime())
    if (answer.link) this.links.set(requestId, answer.link)
    const next = exitApprovalSchema.parse({
      status: answer.status,
      mailTo: receiver,
      askedAt: approval && !changed && !options.renew ? approval.askedAt : now.toISOString(),
      approvedAt:
        answer.status === 'approved'
          ? (answer.approvedAt ?? now.toISOString())
          : answer.status === 'expired' && !changed && !options.renew
            ? (approval?.approvedAt ?? null)
            : null,
      lastDay: output.lastDay,
      suspendNow,
      renewals: answer.status === 'approved' || changed ? 0 : (options.renewals ?? approval?.renewals ?? 0),
    })
    if (changed || options.renew) this.lists.delete(requestId)
    if (approval?.status === next.status && !changed && !options.renew) return approval
    await this.save(requestId, found.key, next)
    if (next.status === 'refused') await this.deps.mail.askByHand(requestId)
    return next
  }

  private dayCame(output: ConversationOutput): boolean {
    const lines = output.cutoff?.lines ?? []
    const suspended = lines.some((line) => line.system === 'google' && line.state === 'done')
    if (suspended && (!output.files || (output.mail?.to && output.mail.state === 'asked'))) return true
    const first = Math.min(
      ...lines.filter((line) => line.state !== 'done').map((line) => Date.parse(line.at)),
    )
    if (!Number.isFinite(first)) return true
    const { timeZone } = this.deps
    const morning = zonedTime(localDate(new Date(first), timeZone), MORNING, timeZone).getTime()
    return this.now().getTime() >= Math.min(first, morning)
  }

  private async askAgain(requestId: string): Promise<void> {
    const found = await this.find(requestId)
    const approval = found?.output.approval
    if (!found || approval?.status !== 'expired' || approval.stoppedAt) return
    const missing = missingOf(found.output)
    const now = this.now().getTime()
    if (missing.length === 0 || !this.dayCame(found.output)) return
    if (approval.renewals >= maxRenewals) {
      await this.save(requestId, found.key, { ...approval, stoppedAt: this.now().toISOString() })
      await this.tell(requestId, found.person, exitText.stopped, missing)
      return
    }
    if (now < Math.max(Date.parse(approval.askedAt) + VALID_MS, this.askAfter.get(requestId) ?? 0)) return
    this.askAfter.set(requestId, now + RETRY_ASK_MS)
    await this.sync(requestId, { renew: true, renewals: approval.renewals + 1 })
    await this.tell(requestId, found.person, exitText.askedAgain, missing)
  }

  private async tell(
    requestId: string,
    person: Person,
    text: (name: string, missing: string) => string,
    missing: readonly string[],
  ): Promise<void> {
    const { peopleTeam, notify, linkTo } = this.deps
    if (!peopleTeam || !notify) return
    const link = linkTo?.(requestId)
    const words = text(escapeText(person.preferredName ?? person.name), listed(missing))
    for (const id of await peopleTeam()) {
      if (id === person.id) continue
      await notify(id, link ? `${words}\n<${link}|${exitText.open}>` : words).catch((error: unknown) => {
        console.error('exit approval notice failed', messageOf(error))
      })
    }
  }

  async renew(viewer: Viewer, requestId: string): Promise<void> {
    if (!viewer.roles.includes('people_team'))
      throw new FlowError('forbidden', 'only the people team asks for the approval again')
    await this.deps.engine.view(viewer, requestId)
    const status = (await this.find(requestId))?.output.approval?.status
    if (status !== 'refused' && status !== 'expired')
      throw new FlowError('invalid_state', 'there is no closed approval to ask again')
    await this.sync(requestId, { renew: true, renewals: 0 }).catch((error: unknown) => {
      if (!(error instanceof ExecutorFailure)) throw error
      throw new FlowError('agents_off', error.message)
    })
    await this.takeBack(requestId)
  }

  private async takeBack(requestId: string): Promise<void> {
    const found = await this.find(requestId)
    if (!found) return
    await this.deps.engine.patchStep(requestId, found.key, (step) => {
      const parsed = conversationOutputSchema.safeParse(step.output)
      if (!parsed.success || !parsed.data.cutoff) return undefined
      const { cutoff } = parsed.data
      const lines = cutoff.lines.map((line) =>
        line.state === 'manual' && withoutOk.includes(line.reason)
          ? { ...line, state: 'pending' as const, reason: null, wait: null }
          : line,
      )
      if (lines.every((line, index) => line === cutoff.lines[index])) return undefined
      return { output: { ...parsed.data, cutoff: { ...cutoff, lines } } }
    })
  }

  async suspendGoogle(
    requestId: string,
    suspend: () => Promise<AccountCut>,
    waited: boolean,
  ): Promise<AccountCut | WaitingCut | RefusedCut> {
    try {
      if (waited) {
        const approval = await this.sync(requestId)
        if (approval?.status !== 'approved') return this.suspensionWaits(requestId, approval)
      }
      const cut = await suspend()
      if (cut.outcome !== 'failed' || cut.code !== 'not_approved') return cut
      const known = (await this.find(requestId))?.output.approval?.status === 'approved'
      const approval = known ? await this.recheck(requestId) : await this.sync(requestId)
      if (approval?.status === 'approved') return known ? cut : { outcome: 'waiting', ask: null }
      return this.suspensionWaits(requestId, approval)
    } catch (error) {
      return this.notCut(error)
    }
  }

  private suspensionWaits(
    requestId: string,
    approval: ExitApproval | null,
  ): AccountCut | WaitingCut | RefusedCut {
    if (approval?.status === 'refused') return { outcome: 'refused', reason: exitText.mailRefused }
    if (approval?.status === 'expired' && approval.stoppedAt)
      return { outcome: 'by_hand', reason: exitText.mailExpired }
    const asked = approval?.status === 'waiting_ok'
    return { outcome: 'waiting', ask: asked ? { link: this.links.get(requestId) ?? null } : null }
  }

  private notCut(error: unknown): AccountCut {
    if (isFinal(error)) return { outcome: 'by_hand', reason: error.message }
    if (!(error instanceof ExecutorFailure)) console.error('exit account not closed', messageOf(error))
    return { outcome: 'failed', reason: reasonOf(error) }
  }

  async closeSlack(requestId: string): Promise<AccountCut | WaitingCut> {
    try {
      const approval = await this.sync(requestId, { due: true })
      if (approval?.status !== 'approved') return this.withoutApproval(approval)
      const { outcome, detail } = await this.deps.exits.closeSlack(requestId)
      if (outcome === 'needs_person') return { outcome: 'by_hand', reason: detail }
      return { outcome: outcome === 'done' ? 'removed' : 'absent' }
    } catch (error) {
      if (isRefusal(error, 'not_approved')) return this.withoutApproval(await this.recheck(requestId))
      return this.notCut(error)
    }
  }

  usage(): FilesUsage {
    return {
      read: async ({ requestId }) => {
        const approval = (await this.find(requestId))?.output.approval
        const given =
          approval?.status === 'approved' || (approval?.status === 'expired' && approval.approvedAt)
        if (!given) return null
        const now = this.now().getTime()
        const known = this.lists.get(requestId)
        if (known && now - known.at < LIST_MS) return known.files
        try {
          const files = await this.deps.exits.files(requestId)
          for (const [id, list] of this.lists) if (now - list.at >= LIST_MS) this.lists.delete(id)
          this.lists.set(requestId, { at: now, files })
          return files
        } catch (error) {
          if (isRefusal(error, 'not_suspended')) return null
          if (!isRefusal(error, 'not_approved')) throw error
          await this.recheck(requestId, true)
          return null
        }
      },
    }
  }

  async cancelled(requestId: string): Promise<void> {
    const step = (await this.deps.engine.stepsOf(requestId)).find(
      (item) => item.definition.action === CONVERSATION,
    )
    const output = conversationOutputSchema.safeParse(step?.output).data
    this.lists.delete(requestId)
    this.links.delete(requestId)
    if (output?.cutoff) await this.cancel(requestId)
  }

  private async cancel(requestId: string): Promise<void> {
    this.toCancel.add(requestId)
    try {
      await this.deps.exits.cancel(requestId)
      this.toCancel.delete(requestId)
    } catch (error) {
      console.error('exit not cancelled, trying again', messageOf(error))
    }
  }

  private async moveMail(requestId: string): Promise<void> {
    const output = (await this.find(requestId))?.output
    const { mail, approval, cutoff } = output ?? {}
    if (!mail?.to || mail.state !== 'asked' || approval?.mailTo !== mail.to) return
    if (cutoff?.lines.find((line) => line.system === 'google')?.state !== 'done') return
    if (mail.nextAt && Date.parse(mail.nextAt) > this.now().getTime()) return
    try {
      const { outcome, detail } = await this.deps.exits.routeMail(requestId)
      if (outcome === 'done') await this.deps.mail.finish(requestId, mail.to)
      else await this.deps.mail.leaveByHand(requestId, mail.to, detail)
    } catch (error) {
      if (isRefusal(error, 'not_approved')) {
        await this.recheck(requestId)
        return
      }
      if (!(error instanceof ExecutorFailure)) throw error
      if (isFinal(error) || mail.attempts + 1 >= MAIL_ATTEMPTS)
        await this.deps.mail.leaveByHand(requestId, mail.to, error.message)
      else
        await this.deps.mail.tryLater(
          requestId,
          mail.to,
          new Date(this.now().getTime() + MAIL_RETRY_MS).toISOString(),
        )
    }
  }

  private withoutApproval(approval: ExitApproval | null): AccountCut | WaitingCut {
    if (approval?.status === 'refused') return { outcome: 'by_hand', reason: exitText.refused }
    if (approval?.status === 'expired' && approval.stoppedAt)
      return { outcome: 'by_hand', reason: exitText.expired }
    return { outcome: 'waiting', ask: null }
  }

  private async recheck(requestId: string, forget = false): Promise<ExitApproval | null> {
    const found = await this.find(requestId)
    if (!found?.output.approval) return null
    this.checkedAt.delete(requestId)
    await this.save(requestId, found.key, {
      ...found.output.approval,
      status: 'waiting_ok',
      approvedAt: forget ? null : found.output.approval.approvedAt,
    })
    return this.sync(requestId)
  }

  private async save(requestId: string, key: string, approval: ExitApproval | null): Promise<void> {
    await this.deps.engine.patchStep(requestId, key, (step) => {
      const parsed = conversationOutputSchema.safeParse(step.output)
      if (step.status !== 'done' || !parsed.success) return undefined
      const output: ConversationOutput = { ...parsed.data, approval }
      return { output }
    })
  }

  private async find(requestId: string): Promise<Found | null> {
    const { engine, core } = this.deps
    const request = await engine.requestOf(requestId)
    if (request?.kind !== 'offboarding' || request.status !== 'running' || !request.personId) return null
    const steps = await engine.stepsOf(requestId)
    const step = steps.find((item) => item.definition.action === CONVERSATION)
    const exit = steps.find((item) => item.definition.action === EXIT)
    const output = conversationOutputSchema.safeParse(step?.output).data
    const person = await core.getPerson(request.personId)
    if (!step || step.status !== 'done' || !output?.cutoff || !person) return null
    const approved = exitOutputSchema.safeParse(exit?.output).data ?? null
    return { key: step.key, person, output, suspendNow: suspendsNow(approved, exit?.status === 'done') }
  }
}
