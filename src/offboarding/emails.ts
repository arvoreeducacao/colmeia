import { z } from 'zod'
import { sendMoment, sendMomentText } from '../admission/first-day.js'
import { companyOf, fillTemplate } from '../admission/journey.js'
import { PLACEHOLDER } from '../admission/journey-starter.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import {
  type ActionContext,
  type ActionResult,
  type FlowAction,
  type FlowEngine,
  FlowError,
} from '../flows/engine.js'
import { type FlowRequest, type FlowStep, scheduledEmail } from '../flows/model.js'
import { isPeopleTeam } from '../flows/policy.js'
import { stepDocument } from '../flows/step-document.js'
import type { ExitAsks } from './asks.js'
import { exitEmailSubject, LAST_DAY, PAY_BY } from './email-starter.js'
import { askedByLeaver, exitOutputSchema, payBy } from './model.js'

export const EXIT_EMAIL = 'draft_email'
const PURPOSE = 'offboarding'
const HOUR = 60 * 60 * 1000

export const exitEmailOutputSchema = z.object({
  draft: z.string(),
  lastDay: z.string(),
  readBy: z.string().nullable().default(null),
  byHand: z.boolean().default(false),
  approvedAt: z.string().nullable().default(null),
  approvedBy: z.string().nullable().default(null),
  sentAt: z.string().nullable().default(null),
})
export type ExitEmailOutput = z.infer<typeof exitEmailOutputSchema>

export const emailApprovalSchema = z.object({
  text: z.string().trim().min(1).max(8000).nullable().default(null),
  byHand: z.boolean().default(false),
})
export type EmailApproval = z.infer<typeof emailApprovalSchema>

export type ExitEmailErrorCode = 'contact_missing' | 'mailbox_missing' | 'unfinished'

export class ExitEmailError extends Error {
  constructor(readonly code: ExitEmailErrorCode) {
    super(`exit e-mail: ${code}`)
    this.name = 'ExitEmailError'
  }
}

export type PersonalMail = {
  ready(personId: string): Promise<boolean>
  send(input: { from: string; to: string; subject: string; body: string }): Promise<unknown>
}

export type ExitEmailsDeps = {
  engine: Pick<FlowEngine, 'stepsOf' | 'patchStep' | 'approveStep' | 'completeStep' | 'requestOf' | 'wake'>
  core: Pick<CoreStore, 'getPerson'>
  asks: Pick<ExitAsks, 'contact'>
  mail?: PersonalMail
  timeZone: string
}

type EmailState = 'to_read' | 'scheduled' | 'not_sent'

const longDate = (date: string) => date.split('-').reverse().join('/')
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

const outputOf = (step: Pick<FlowStep, 'output'>): ExitEmailOutput | null =>
  exitEmailOutputSchema.safeParse(step.output).data ?? null

export function withLastDay(output: ExitEmailOutput, lastDay: string): ExitEmailOutput {
  if (output.lastDay === lastDay) return output
  const dates = new Map([
    [longDate(output.lastDay), longDate(lastDay)],
    [longDate(payBy(output.lastDay)), longDate(payBy(lastDay))],
  ])
  const old = new RegExp([...dates.keys()].join('|'), 'g')
  return { ...output, lastDay, draft: output.draft.replace(old, (date) => dates.get(date) ?? date) }
}

export function withoutDraft(output: unknown): unknown {
  return output && typeof output === 'object' ? { ...output, draft: null } : output
}

function stateOf(step: FlowStep, output: ExitEmailOutput): EmailState | null {
  if (output.sentAt) return null
  if (step.status === 'awaiting_approval') return 'to_read'
  if (step.status !== 'waiting') return null
  return output.approvedAt ? 'scheduled' : 'not_sent'
}

const notSent = (output: ExitEmailOutput, reason: string): ActionResult => ({
  status: 'waiting',
  note: `${reason} Mande de novo ou mande à mão o texto preparado.`,
  output: { ...output, readBy: null, approvedAt: null, approvedBy: null },
  wakeAt: null,
})

export class ExitEmails {
  constructor(private readonly deps: ExitEmailsDeps) {}

  action(): FlowAction {
    return {
      key: EXIT_EMAIL,
      name: 'Escrever o e-mail da saída',
      run: (ctx) => this.run(ctx),
      approved: (ctx) => this.approved(ctx),
    }
  }

  private async ready(request: FlowRequest): Promise<{ lastDay: string } | { note: string; again: boolean }> {
    const steps = await this.deps.engine.stepsOf(request.id)
    const exit = steps.find((step) => step.definition.action === 'draft_exit')
    const approved = exit?.status === 'done' ? exitOutputSchema.safeParse(exit.output).data : undefined
    if (!approved) return { note: 'Espera a aprovação do último dia.', again: true }
    if (!askedByLeaver(request)) {
      const talk = steps.find((step) => step.definition.action === 'prepare_conversation')
      if (talk?.status === 'skipped')
        return {
          note: 'A conversa de desligamento ficou fora do plano. Este e-mail não sai pela Colmeia.',
          again: false,
        }
      if (talk?.status !== 'done')
        return { note: 'Espera a confirmação da conversa de desligamento.', again: true }
    }
    return { lastDay: approved.lastDay }
  }

  private async run(ctx: ActionContext): Promise<ActionResult> {
    const previous = outputOf(ctx.step)
    if (previous?.sentAt) return { status: 'done', note: 'Mandado por e-mail.', output: previous }
    const wasApproved = ctx.step.approval === null
    if (wasApproved && previous?.approvedAt) return this.deliver(ctx, previous)
    if (wasApproved)
      return { status: 'waiting', note: 'Este e-mail precisa da leitura de Gente antes de sair.' }
    const ready = await this.ready(ctx.request)
    if ('note' in ready)
      return ready.again
        ? { status: 'waiting', note: ready.note, wakeAt: new Date(ctx.now.getTime() + HOUR) }
        : { status: 'skipped', note: ready.note }
    const person = ctx.request.personId ? await this.deps.core.getPerson(ctx.request.personId) : undefined
    if (!person) throw new Error('the person of the offboarding is gone')
    const company = companyOf(person.workEmail)
    const document = stepDocument(ctx.definition, ctx.step.definition.name, company)
    if (!document) return { status: 'skipped', note: 'O modelo não tem o texto deste e-mail.' }
    const draft = fillTemplate(document.body, {
      name: firstName(person.preferredName ?? person.name),
      leader: null,
      company,
      workEmail: person.workEmail,
    })
      .replaceAll(LAST_DAY, longDate(ready.lastDay))
      .replaceAll(PAY_BY, longDate(payBy(ready.lastDay)))
    return {
      status: 'done',
      note: PLACEHOLDER.test(draft)
        ? 'O texto tem um trecho para Gente completar antes de sair.'
        : 'E-mail pronto para Gente ler.',
      output: exitEmailOutputSchema.parse({ draft, lastDay: ready.lastDay }),
    }
  }

  private async approved(ctx: ActionContext & { approverId: string }): Promise<Partial<ActionResult>> {
    const output = outputOf(ctx.step)
    if (output?.readBy !== ctx.approverId)
      throw new FlowError('invalid_state', 'the e-mail is approved on its own page')
    if (PLACEHOLDER.test(output.draft))
      throw new FlowError('invalid_input', 'the e-mail still has a part to complete')
    const approved: ExitEmailOutput = {
      ...output,
      approvedAt: ctx.now.toISOString(),
      approvedBy: ctx.approverId,
    }
    if (output.byHand) return { status: 'done', note: 'Aprovado e mandado à mão.', output: approved }
    return this.deliver(ctx, approved)
  }

  private async deliver(ctx: ActionContext, approved: ExitEmailOutput): Promise<ActionResult> {
    const moment = scheduledEmail(ctx.step.definition)
      ? sendMoment(ctx.step.dueDate, this.deps.timeZone)
      : null
    if (moment && moment > ctx.now)
      return {
        status: 'waiting',
        note: `Aprovado. Sai em ${sendMomentText(moment, this.deps.timeZone)}.`,
        output: approved,
        wakeAt: moment,
      }
    const ready = await this.ready(ctx.request)
    if ('note' in ready)
      return ready.again
        ? {
            status: 'waiting',
            note: ready.note,
            output: approved,
            wakeAt: new Date(ctx.now.getTime() + HOUR),
          }
        : notSent(approved, ready.note)
    const current = withLastDay(approved, ready.lastDay)
    const from = current.approvedBy
    const contact = from
      ? await this.deps.asks.contact({ personId: from, purpose: PURPOSE }, ctx.request.id)
      : null
    if (!from || !contact) return notSent(current, 'Falta confirmar o e-mail pessoal.')
    try {
      if (!this.deps.mail) throw new Error('no mail channel')
      await this.deps.mail.send({
        from,
        to: contact.email,
        subject: exitEmailSubject(ctx.step.definition.name),
        body: current.draft,
      })
    } catch (error) {
      console.error('exit e-mail not sent', error instanceof Error ? error.name : 'unknown')
      return notSent(current, 'O Gmail de quem aprovou não mandou o e-mail.')
    }
    return {
      status: 'done',
      note: 'Aprovado e mandado por e-mail.',
      output: { ...current, sentAt: ctx.now.toISOString() },
    }
  }

  async approve(viewer: Viewer, requestId: string, key: string, input: EmailApproval): Promise<void> {
    const { engine } = this.deps
    if (!isPeopleTeam(viewer)) throw new FlowError('forbidden', 'only the people team approves the e-mails')
    const request = await engine.requestOf(requestId)
    const step = (await engine.stepsOf(requestId)).find((candidate) => candidate.key === key)
    if (request?.kind !== 'offboarding' || step?.definition.action !== EXIT_EMAIL)
      throw new FlowError('not_found', 'e-mail not found')
    const output = outputOf(step)
    const state = output ? stateOf(step, output) : null
    if (request.closedAt || !output || !state)
      throw new FlowError('invalid_state', 'the e-mail is not waiting for the people team')
    const draft = input.text ?? output.draft
    if (PLACEHOLDER.test(draft)) throw new ExitEmailError('unfinished')
    if (!input.byHand) await this.requireChannel(viewer, requestId)
    const now = new Date().toISOString()
    const change = (current: ExitEmailOutput): ExitEmailOutput => {
      if (state === 'to_read') return { ...current, draft, readBy: viewer.personId, byHand: input.byHand }
      if (input.byHand) return { ...current, draft, byHand: true, approvedAt: null, approvedBy: null }
      return { ...current, draft, approvedAt: now, approvedBy: viewer.personId }
    }
    let changed = false
    await engine.patchStep(requestId, key, (current) => {
      const latest = outputOf(current)
      if (!latest || stateOf(current, latest) !== state) return undefined
      changed = true
      return { output: change(latest) }
    })
    if (!changed) throw new FlowError('invalid_state', 'the e-mail already changed')
    if (state === 'to_read') await engine.approveStep(viewer, requestId, key)
    else if (input.byHand) await engine.completeStep(viewer, requestId, key, 'Mandado à mão por Gente.')
    else if (state === 'not_sent') await engine.wake(requestId, key)
  }

  private async requireChannel(viewer: Viewer, requestId: string): Promise<void> {
    const contact = await this.deps.asks.contact({ personId: viewer.personId, purpose: PURPOSE }, requestId)
    if (!contact) throw new ExitEmailError('contact_missing')
    if (!(await this.deps.mail?.ready(viewer.personId))) throw new ExitEmailError('mailbox_missing')
  }
}
