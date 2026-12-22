import type { Stage, TrialKind } from '../../flows/types.js'
import {
  agentReader,
  type LoadedApplication,
  logFailure,
  type RecruitingContext,
  RecruitingError,
} from '../context.js'
import { type TrialProvider, TrialUnavailableError } from '../ports.js'
import type { Trial } from '../types.js'
import { type InviteLocale, inviteText } from './invite-text.js'
import type { TrialPlan } from './store.js'

export const trialNames: Record<TrialKind, string> = {
  sales_call: 'Ligação simulada',
  coding: 'Entrevista de código',
}

const DAY_MS = 86_400_000
export const MAX_CALL_LINK_DAYS = 30

export type PreviewedTrial = Pick<Trial, 'locale' | 'format' | 'scheduledAt' | 'expiresAt'>

export type TrialSteps = {
  send(loaded: LoadedApplication, text: string, byEmail: boolean): Promise<boolean>
  advance(loaded: LoadedApplication, stage: Stage, reason: string): Promise<void>
  reject(loaded: LoadedApplication, stage: Stage, reason: string): Promise<void>
}

export class TrialsService {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly provider: TrialProvider,
    private readonly steps: TrialSteps,
  ) {}

  async invite(loaded: LoadedApplication, plan?: TrialPlan, byEmail = false): Promise<Trial | undefined> {
    const { application, opening } = loaded
    const stage = this.ctx.stageOf(opening, application.stage)
    if (!stage.trial || application.status !== 'active') return undefined
    const existing = await this.ctx.deps.store.getTrial(application.id, stage.key)
    if (existing && existing.status !== 'expired' && existing.status !== 'failed') return existing
    try {
      return await this.sendInvite(loaded, stage, stage.trial, plan, byEmail)
    } catch (error) {
      if (error instanceof TrialUnavailableError) {
        await this.ctx.event(
          application.id,
          null,
          'trial_failed',
          `${stage.name} não está ligada na Colmeia: mova a pessoa candidata à mão.`,
          { stage: stage.key },
        )
      }
      throw error
    }
  }

  async resendLink(loaded: LoadedApplication): Promise<boolean> {
    const { application, opening } = loaded
    const stage = this.ctx.stageOf(opening, application.stage)
    if (!stage.trial) return false
    const trial = await this.ctx.deps.store.getTrial(application.id, stage.key)
    if (trial?.status !== 'invited' || trial.linkSentAt) return false
    await this.sendInvite(loaded, stage, stage.trial)
    return true
  }

  private async renew(
    loaded: LoadedApplication,
    stage: Stage,
    kind: TrialKind,
    { plan, expiresAt }: { plan?: TrialPlan; expiresAt?: string } = {},
  ) {
    const { application, opening, candidate } = loaded
    const { store } = this.ctx.deps
    const reader = agentReader('trial_invite')
    const [email, phone] = await Promise.all([
      store.readApplicantContact(reader, application.id, 'email'),
      candidate.hasPhone ? store.readApplicantContact(reader, application.id, 'phone') : null,
    ])
    const invite = await this.provider.invite({
      kind,
      reference: `${application.id}:${stage.key}`,
      name: candidate.name,
      email,
      phone,
      openingId: opening.id,
      openingTitle: opening.title,
    })
    const trial = await store.addTrial({
      applicationId: application.id,
      stage: stage.key,
      kind,
      externalId: invite.externalId,
      expiresAt: expiresAt ?? invite.expiresAt,
      at: this.ctx.now(),
      plan,
    })
    return { trial, link: invite.link }
  }

  private textFor(
    { opening, candidate }: LoadedApplication,
    stage: Stage,
    trial: Pick<Trial, 'kind' | 'locale' | 'format' | 'scheduledAt' | 'expiresAt'>,
    link: string | null,
  ) {
    return inviteText(
      {
        kind: trial.kind,
        name: candidate.name,
        openingTitle: opening.title,
        stageName: stage.name,
        locale: trial.locale,
        format: trial.format,
        scheduledAt: trial.scheduledAt,
        expiresAt: trial.expiresAt,
        link,
      },
      this.ctx.hours,
    )
  }

  preview(loaded: LoadedApplication, stage: Stage, trial: PreviewedTrial): string {
    return this.textFor(loaded, stage, { ...trial, kind: 'coding' }, '…')
  }

  private async waitingCodingTrial(loaded: LoadedApplication): Promise<{ stage: Stage; trial: Trial }> {
    const { application, opening } = loaded
    const stage = this.ctx.stageOf(opening, application.stage)
    const trial =
      stage.trial === 'coding' && application.status === 'active'
        ? await this.ctx.deps.store.getTrial(application.id, stage.key)
        : undefined
    if (trial?.status !== 'invited' || Date.parse(trial.expiresAt) <= this.ctx.now().getTime())
      throw new RecruitingError('invalid_state', 'no coding interview is waiting for the candidate')
    return { stage, trial }
  }

  async noticePreview(loaded: LoadedApplication): Promise<{ text: string; locale: InviteLocale }> {
    const { stage, trial } = await this.waitingCodingTrial(loaded)
    return {
      text: this.textFor(loaded, stage, trial, trial.linkSentAt ? null : '…'),
      locale: trial.locale,
    }
  }

  async notify(
    loaded: LoadedApplication,
    by: { personId: string; name: string },
    send: (text: string) => Promise<unknown>,
  ): Promise<void> {
    const { stage, trial } = await this.waitingCodingTrial(loaded)
    const fresh = trial.linkSentAt ? { trial, link: null } : await this.renew(loaded, stage, trial.kind)
    await send(this.textFor(loaded, stage, fresh.trial, fresh.link))
    if (fresh.link) await this.ctx.deps.store.markTrialLinkSent(fresh.trial.id)
    await this.ctx.event(
      loaded.application.id,
      by.personId,
      'trial_invited',
      `${by.name} avisou a pessoa candidata sobre a ${stage.name}`,
      { stage: stage.key },
    )
  }

  private async renewableCall(loaded: LoadedApplication): Promise<{ stage: Stage; trial: Trial }> {
    const { application, opening } = loaded
    const { store } = this.ctx.deps
    const stage = this.ctx.stageOf(opening, application.stage)
    const trial =
      stage.trial === 'sales_call' && application.status === 'active'
        ? await store.getTrial(application.id, stage.key)
        : undefined
    if (!trial || trial.status === 'done')
      throw new RecruitingError('invalid_state', 'no sales call is open for the candidate')
    if (await store.inTrialCall(trial.id))
      throw new RecruitingError('invalid_state', 'the candidate is in a call right now')
    return { stage, trial }
  }

  private untilEndOf(day: string): string {
    const end = Date.parse(`${day}T23:59:00Z`) - this.ctx.hours.utcOffsetMinutes * 60_000
    const ahead = end - this.ctx.now().getTime()
    if (!(ahead > 0 && ahead <= (MAX_CALL_LINK_DAYS + 1) * DAY_MS))
      throw new RecruitingError('invalid_input', 'the link can last up to 30 days')
    return new Date(end).toISOString()
  }

  async previewCallLink(loaded: LoadedApplication, until: string): Promise<string> {
    const { stage, trial } = await this.renewableCall(loaded)
    return this.textFor(loaded, stage, { ...trial, expiresAt: this.untilEndOf(until) }, '…')
  }

  async renewCallLink(
    loaded: LoadedApplication,
    by: { personId: string; name: string },
    until: string | null,
    send: (text: string) => Promise<boolean>,
  ): Promise<boolean> {
    const { stage, trial } = await this.renewableCall(loaded)
    const expiresAt = until ? this.untilEndOf(until) : undefined
    const fresh = await this.renew(loaded, stage, trial.kind, { expiresAt })
    const delivered = await send(this.textFor(loaded, stage, fresh.trial, fresh.link))
    if (delivered) await this.ctx.deps.store.markTrialLinkSent(fresh.trial.id)
    await this.ctx.event(
      loaded.application.id,
      by.personId,
      'trial_invited',
      delivered
        ? `${by.name} mandou um link novo da ${stage.name}`
        : `${by.name} abriu um link novo da ${stage.name}; ele vai quando a pessoa candidata responder`,
      { stage: stage.key },
    )
    return delivered
  }

  private async sendInvite(
    loaded: LoadedApplication,
    stage: Stage,
    kind: TrialKind,
    plan?: TrialPlan,
    byEmail = false,
  ): Promise<Trial> {
    const { application } = loaded
    const { store } = this.ctx.deps
    const { trial, link } = await this.renew(loaded, stage, kind, { plan })
    const text = this.textFor(loaded, stage, trial, link)
    const delivered = await this.steps.send(loaded, text, byEmail)
    if (delivered) await store.markTrialLinkSent(trial.id)
    await this.ctx.event(
      application.id,
      null,
      'trial_invited',
      delivered
        ? `IA mandou o link da ${stage.name}`
        : `IA abriu a ${stage.name}; o link vai quando a pessoa candidata responder`,
      { stage: stage.key },
    )
    return trial
  }

  async poll(): Promise<number> {
    let finished = 0
    for (const trial of await this.ctx.deps.store.listWaitingTrials()) {
      const done = await this.check(trial).catch((error) => {
        logFailure('trial check', trial.id)(error)
        return false
      })
      if (done) finished += 1
    }
    return finished
  }

  private async check(trial: Trial): Promise<boolean> {
    const { store } = this.ctx.deps
    const loaded = await this.ctx.loadApplication(trial.applicationId)
    if (!loaded) return false
    const stage = loaded.opening.stages.find((s) => s.key === trial.stage)
    const name = stage?.name ?? trialNames[trial.kind]
    const outcome = await this.provider.outcome(trial.kind, trial.externalId)
    if (outcome.status === 'pending') {
      if (Date.parse(trial.expiresAt) > this.ctx.now().getTime()) return false
      if (!(await store.finishTrial(trial.id, { status: 'expired' }))) return false
      await this.ctx.event(
        trial.applicationId,
        null,
        'trial_expired',
        `O prazo da ${name} acabou sem entrega`,
        {
          stage: trial.stage,
        },
      )
      return true
    }
    if (outcome.status === 'failed') {
      if (!(await store.finishTrial(trial.id, { status: 'failed' }))) return false
      await this.ctx.event(trial.applicationId, null, 'trial_failed', `A ${name} falhou: ${outcome.reason}`, {
        stage: trial.stage,
      })
      return true
    }
    const finished = await store.finishTrial(trial.id, {
      status: 'done',
      score: outcome.score,
      result: outcome.result,
    })
    if (!finished) return false
    const score = String(outcome.score).replace('.', ',')
    await this.ctx.event(trial.applicationId, null, 'trial_done', `Nota ${score} na ${name}`, {
      stage: trial.stage,
      score: outcome.score,
    })
    const { application } = loaded
    if (!stage || application.status !== 'active' || application.stage !== stage.key) return true
    if (stage.minScore === null) return true
    if (outcome.score >= stage.minScore) {
      await this.steps.advance(loaded, stage, `nota ${score} na ${name}`)
    } else {
      await this.steps.reject(
        loaded,
        stage,
        `Nota ${score} na ${name}, abaixo de ${String(stage.minScore).replace('.', ',')}`,
      )
    }
    return true
  }
}
