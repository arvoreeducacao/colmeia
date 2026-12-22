import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { type FlowEngine, FlowError } from '../flows/engine.js'
import {
  type ConversationOutput,
  conversationOutputSchema,
  type MailRoute,
  mailRouteSchema,
} from './model.js'

const CONVERSATION = 'prepare_conversation'
const ACCESS = 'request_revoke'

export type MailRoutesDeps = {
  engine: FlowEngine
  core: CoreStore
  peopleTeam?: () => Promise<string[]>
  notify?: (personId: string, text: string) => Promise<unknown>
  linkTo?: (requestId: string) => string
  now?: () => Date
  confirmedElsewhere?: boolean
}

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const mailRouteText = {
  byHand: (to: string, leaver: string) =>
    `*Passe os e-mails de ${leaver} para ${to}*\nA Colmeia não conseguiu fazer sozinha. O passo a passo está no desligamento.`,
  confirm: (to: string, leaver: string) =>
    `*Confirme quem recebe os e-mails de ${leaver}*\nA liderança pediu que eles cheguem para ${to}.`,
  receives: (leaver: string) =>
    `Os e-mails que chegarem para ${leaver} agora vêm para a sua caixa, porque ${leaver} saiu da empresa.`,
  open: 'Abrir o desligamento',
}

export class MailRoutes {
  constructor(private readonly deps: MailRoutesDeps) {}

  private now(): string {
    return (this.deps.now ?? (() => new Date()))().toISOString()
  }

  async choose(viewer: Viewer, requestId: string, to: string | null): Promise<MailRoute> {
    const { core, engine } = this.deps
    const { request, steps } = await engine.view(viewer, requestId)
    const step = steps.find((item) => item.definition.action === CONVERSATION)
    if (request.kind !== 'offboarding' || request.status !== 'running' || !step)
      throw new FlowError('invalid_state', 'this request has no mail to route')
    if (!step.canAct || viewer.personId === request.personId)
      throw new FlowError('forbidden', 'only the leadership and the people team choose who gets the mail')
    const target = to ? await core.getPerson(to) : null
    if (to && (!target || target.id === request.personId || target.status === 'offboarded'))
      throw new FlowError('invalid_input', 'the mail goes only to someone of the company')
    const by = await core.getPerson(viewer.personId)
    const peopleTeam = viewer.roles.includes('people_team')
    const access = steps.find((item) => item.definition.action === ACCESS)
    const approved = !access || access.status === 'done' || access.status === 'skipped'
    const at = this.now()
    const route = await this.change(requestId, step.key, (current) => {
      if (
        current &&
        current.to !== null &&
        (current.state === 'done' || (current.confirmedAt && !peopleTeam))
      )
        throw new FlowError('invalid_state', 'the people team already confirmed who gets the mail')
      const confirmed = target !== null && peopleTeam && approved && !this.deps.confirmedElsewhere
      return mailRouteSchema.parse({
        to: target?.id ?? null,
        toName: target ? (target.preferredName ?? target.name) : null,
        askedAt: at,
        askedBy: viewer.personId,
        askedByName: by?.preferredName ?? by?.name ?? 'A liderança',
        state: confirmed ? 'manual' : 'asked',
        ...(confirmed ? { confirmedAt: at, confirmedBy: viewer.personId } : {}),
      })
    })
    if (route.to && route.state === 'asked' && approved && !this.deps.confirmedElsewhere)
      await this.tellPeopleTeam(requestId, route)
    return route
  }

  async confirm(viewer: Viewer, requestId: string): Promise<MailRoute> {
    this.requirePeopleTeam(viewer)
    const at = this.now()
    return this.change(requestId, await this.keyOf(requestId), (current) => {
      if (!current?.to || current.state !== 'asked')
        throw new FlowError('invalid_state', 'there is no mail route to confirm')
      return { ...current, state: 'manual', confirmedAt: at, confirmedBy: viewer.personId }
    })
  }

  async markDone(viewer: Viewer, requestId: string): Promise<MailRoute> {
    this.requirePeopleTeam(viewer)
    const at = this.now()
    const route = await this.change(requestId, await this.keyOf(requestId), (current) => {
      if (!current?.to || current.state !== 'manual')
        throw new FlowError('invalid_state', 'there is no mail route to finish by hand')
      return { ...current, state: 'done', doneAt: at, doneBy: viewer.personId }
    })
    if (route.to)
      await this.tell([route.to], mailRouteText.receives(escapeText(await this.leaverOf(requestId))))
    return route
  }

  async finish(requestId: string, to: string): Promise<void> {
    const at = this.now()
    const moved = await this.settle(requestId, to, (route) => ({
      ...route,
      state: 'done',
      confirmedAt: route.confirmedAt ?? at,
      doneAt: at,
      nextAt: null,
      reason: null,
    }))
    if (moved) await this.tell([to], mailRouteText.receives(escapeText(await this.leaverOf(requestId))))
  }

  async leaveByHand(requestId: string, to: string, reason: string | null): Promise<void> {
    const left = await this.settle(requestId, to, (route) => ({
      ...route,
      state: 'manual',
      confirmedAt: route.confirmedAt ?? this.now(),
      nextAt: null,
      reason,
    }))
    if (left) await this.tellPeopleTeam(requestId, left)
  }

  async tryLater(requestId: string, to: string, nextAt: string): Promise<void> {
    await this.settle(requestId, to, (route) => ({ ...route, attempts: route.attempts + 1, nextAt }))
  }

  async askByHand(requestId: string): Promise<void> {
    const route = await this.of(requestId)
    if (route?.to && route.state === 'asked') await this.tellPeopleTeam(requestId, route)
  }

  private async settle(
    requestId: string,
    to: string,
    next: (route: MailRoute) => MailRoute,
  ): Promise<MailRoute | null> {
    let settled: MailRoute | null = null
    await this.change(requestId, await this.keyOf(requestId), (current) => {
      if (!current) throw new FlowError('invalid_state', 'there is no mail route')
      if (current.to !== to || current.state !== 'asked') return current
      settled = next(current)
      return settled
    })
    return settled
  }

  async accessApproved(requestId: string): Promise<void> {
    if (this.deps.confirmedElsewhere) return
    const route = await this.of(requestId)
    if (route?.to && route.state === 'asked') await this.tellPeopleTeam(requestId, route)
  }

  async of(requestId: string): Promise<MailRoute | null> {
    const step = (await this.deps.engine.stepsOf(requestId)).find(
      (item) => item.definition.action === CONVERSATION,
    )
    return conversationOutputSchema.safeParse(step?.output).data?.mail ?? null
  }

  private requirePeopleTeam(viewer: Viewer): void {
    if (!viewer.roles.includes('people_team'))
      throw new FlowError('forbidden', 'only the people team confirms who gets the mail')
  }

  private async keyOf(requestId: string): Promise<string> {
    const request = await this.deps.engine.requestOf(requestId)
    const step = (await this.deps.engine.stepsOf(requestId)).find(
      (item) => item.definition.action === CONVERSATION,
    )
    if (request?.kind !== 'offboarding' || request.status !== 'running' || !step)
      throw new FlowError('invalid_state', 'this request has no mail to route')
    return step.key
  }

  private async change(
    requestId: string,
    key: string,
    next: (route: MailRoute | null) => MailRoute,
  ): Promise<MailRoute> {
    let changed: MailRoute | null = null
    await this.deps.engine.patchStep(requestId, key, (step) => {
      const parsed = conversationOutputSchema.safeParse(step.output)
      if (step.status !== 'done' || !parsed.success || !parsed.data.cutoff) return undefined
      changed = next(parsed.data.mail)
      const output: ConversationOutput = { ...parsed.data, mail: changed }
      return { output }
    })
    if (!changed) throw new FlowError('invalid_state', 'the conversation is not confirmed yet')
    return changed
  }

  private async leaverOf(requestId: string): Promise<string> {
    const request = await this.deps.engine.requestOf(requestId)
    const person = request?.personId ? await this.deps.core.getPerson(request.personId) : undefined
    return person?.preferredName ?? person?.name ?? 'quem saiu'
  }

  private async tellPeopleTeam(requestId: string, route: MailRoute): Promise<void> {
    if (!this.deps.peopleTeam) return
    const text = mailRouteText[route.state === 'manual' ? 'byHand' : 'confirm'](
      escapeText(route.toName ?? ''),
      escapeText(await this.leaverOf(requestId)),
    )
    const link = this.deps.linkTo?.(requestId)
    await this.tell(await this.deps.peopleTeam(), link ? `${text}\n<${link}|${mailRouteText.open}>` : text)
  }

  private async tell(ids: readonly string[], text: string): Promise<void> {
    for (const id of ids) {
      await this.deps.notify?.(id, text).catch((error: unknown) => {
        console.error('mail route notice failed', error instanceof Error ? error.message : error)
      })
    }
  }
}
