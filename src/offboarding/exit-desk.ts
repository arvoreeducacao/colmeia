import type { AccountCut } from '../access/index.js'
import { ExecutorFailure } from '../access/ports.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import { type FlowEngine, FlowError } from '../flows/engine.js'
import type { FilesUsage, UsedFile } from './files.js'
import type { MailRoutes } from './mail-route.js'
import {
  type ConversationOutput,
  conversationOutputSchema,
  type ExitApproval,
  exitApprovalSchema,
} from './model.js'

const CONVERSATION = 'prepare_conversation'
const TICK_MS = 60 * 1000
const CHECK_MS = 50 * 1000
const ASK_AFTER_MS = 10 * 60 * 1000
const MAIL_RETRY_MS = 5 * 60 * 1000
const MAIL_ATTEMPTS = 5

export type ExitAsk = {
  requestId: string
  email: string
  name: string
  lastDay: string
  mailTo: string | null
  again?: true
}

export type ExitAnswer = { status: ExitApproval['status']; approvedAt: string | null }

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
  now?: () => Date
}

export const exitText = {
  refused: 'O time de Gente não deu o ok para a remoção automática. Encerre a conta no painel do Slack.',
  expired: 'O ok do time de Gente venceu. Encerre a conta no painel do Slack ou peça o ok de novo.',
  failed: 'Não deu para concluir agora.',
}

const isRefusal = (error: unknown, code: string) => error instanceof ExecutorFailure && error.code === code
const isFinal = (error: unknown): error is ExecutorFailure =>
  isRefusal(error, 'protected') || isRefusal(error, 'not_enabled')
const reasonOf = (error: unknown) => (error instanceof ExecutorFailure ? error.message : exitText.failed)
const messageOf = (error: unknown) => (error instanceof Error ? error.message : error)

type Found = { key: string; person: Person; output: ConversationOutput }

export class ExitDesk {
  private readonly checkedAt = new Map<string, number>()
  private readonly toCancel = new Set<string>()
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

  private async follow(requestId: string): Promise<void> {
    try {
      if ((await this.sync(requestId))?.status === 'approved') await this.moveMail(requestId)
    } catch (error) {
      if (!isFinal(error)) throw error
      const mail = await this.deps.mail.of(requestId)
      if (mail?.to && mail.state === 'asked')
        await this.deps.mail.leaveByHand(requestId, mail.to, error.message)
    }
  }

  async sync(
    requestId: string,
    options: { due?: boolean; renew?: boolean } = {},
  ): Promise<ExitApproval | null> {
    const found = await this.find(requestId)
    if (!found?.output.cutoff) return null
    const { output, person } = found
    const { approval, mail, cutoff } = output
    const now = this.now()
    const receiver = mail?.state === 'asked' ? mail.to : (approval?.mailTo ?? null)
    const changed = approval !== null && approval.mailTo !== receiver
    if (!approval) {
      const waited = now.getTime() - Date.parse(cutoff?.confirmedAt ?? '') >= ASK_AFTER_MS
      if (!options.due && !mail && !waited) return null
    } else if (!changed && !options.renew) {
      if (approval.status !== 'waiting_ok') return approval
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
      ...(options.renew ? { again: true } : {}),
    })
    this.checkedAt.set(requestId, now.getTime())
    const next = exitApprovalSchema.parse({
      status: answer.status,
      mailTo: receiver,
      askedAt: approval && !changed && !options.renew ? approval.askedAt : now.toISOString(),
      approvedAt: answer.status === 'approved' ? (answer.approvedAt ?? now.toISOString()) : null,
    })
    if (approval?.status === next.status && !changed && !options.renew) return approval
    await this.save(requestId, found.key, next)
    if (next.status === 'refused' || next.status === 'expired') await this.deps.mail.askByHand(requestId)
    return next
  }

  async renew(viewer: Viewer, requestId: string): Promise<void> {
    if (!viewer.roles.includes('people_team'))
      throw new FlowError('forbidden', 'only the people team asks for the approval again')
    await this.deps.engine.view(viewer, requestId)
    const status = (await this.find(requestId))?.output.approval?.status
    if (status !== 'refused' && status !== 'expired')
      throw new FlowError('invalid_state', 'there is no closed approval to ask again')
    await this.sync(requestId, { renew: true }).catch((error: unknown) => {
      if (!(error instanceof ExecutorFailure)) throw error
      throw new FlowError('agents_off', error.message)
    })
  }

  async closeSlack(requestId: string): Promise<AccountCut | 'waiting'> {
    try {
      const approval = await this.sync(requestId, { due: true })
      if (approval?.status !== 'approved') return this.withoutApproval(approval)
      const { outcome, detail } = await this.deps.exits.closeSlack(requestId)
      if (outcome === 'needs_person') return { outcome: 'by_hand', reason: detail }
      return { outcome: outcome === 'done' ? 'removed' : 'absent' }
    } catch (error) {
      if (isRefusal(error, 'not_approved')) return this.withoutApproval(await this.recheck(requestId))
      if (isFinal(error)) return { outcome: 'by_hand', reason: error.message }
      if (!(error instanceof ExecutorFailure)) console.error('exit slack not closed', messageOf(error))
      return { outcome: 'failed', reason: reasonOf(error) }
    }
  }

  usage(): FilesUsage {
    return {
      read: async ({ requestId }) => {
        if ((await this.find(requestId))?.output.approval?.status !== 'approved') return null
        try {
          return await this.deps.exits.files(requestId)
        } catch (error) {
          if (isRefusal(error, 'not_suspended')) return null
          if (!isRefusal(error, 'not_approved')) throw error
          await this.recheck(requestId)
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

  private withoutApproval(approval: ExitApproval | null): AccountCut | 'waiting' {
    if (approval?.status === 'refused') return { outcome: 'by_hand', reason: exitText.refused }
    if (approval?.status === 'expired') return { outcome: 'by_hand', reason: exitText.expired }
    return 'waiting'
  }

  private async recheck(requestId: string): Promise<ExitApproval | null> {
    const found = await this.find(requestId)
    if (!found?.output.approval) return null
    this.checkedAt.delete(requestId)
    await this.save(requestId, found.key, {
      ...found.output.approval,
      status: 'waiting_ok',
      approvedAt: null,
    })
    return this.sync(requestId)
  }

  private async save(requestId: string, key: string, approval: ExitApproval): Promise<void> {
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
    const step = (await engine.stepsOf(requestId)).find((item) => item.definition.action === CONVERSATION)
    const output = conversationOutputSchema.safeParse(step?.output).data
    const person = await core.getPerson(request.personId)
    if (!step || step.status !== 'done' || !output?.cutoff || !person) return null
    return { key: step.key, person, output }
  }
}
