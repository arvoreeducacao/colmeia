import type { Stage, TrialKind } from '../../flows/types.js'
import {
  agentReader,
  firstName,
  type LoadedApplication,
  logFailure,
  type RecruitingContext,
} from '../context.js'
import { type TrialProvider, TrialUnavailableError } from '../ports.js'
import { formatLocal } from '../slots.js'
import type { Trial } from '../types.js'

export const trialNames: Record<TrialKind, string> = {
  sales_call: 'Ligação simulada',
  coding: 'Entrevista de código',
}

const trialHints: Record<TrialKind, string> = {
  sales_call:
    'É uma ligação de até 10 minutos com um cliente simulado por IA, feita no navegador. Use fone e microfone num lugar silencioso.',
  coding: 'É um problema de código para resolver no navegador, trabalhando com agentes de IA.',
}

export type TrialSteps = {
  send(loaded: LoadedApplication, text: string): Promise<boolean>
  advance(loaded: LoadedApplication, stage: Stage, reason: string): Promise<void>
  reject(loaded: LoadedApplication, stage: Stage, reason: string): Promise<void>
}

export class TrialsService {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly provider: TrialProvider,
    private readonly steps: TrialSteps,
  ) {}

  async invite(loaded: LoadedApplication): Promise<Trial | undefined> {
    const { application, opening } = loaded
    const stage = this.ctx.stageOf(opening, application.stage)
    if (!stage.trial || application.status !== 'active') return undefined
    const existing = await this.ctx.deps.store.getTrial(application.id, stage.key)
    if (existing && existing.status !== 'expired' && existing.status !== 'failed') return existing
    try {
      return await this.sendInvite(loaded, stage, stage.trial)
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

  private async sendInvite(loaded: LoadedApplication, stage: Stage, kind: TrialKind): Promise<Trial> {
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
      openingTitle: opening.title,
    })
    const trial = await store.addTrial({
      applicationId: application.id,
      stage: stage.key,
      kind,
      externalId: invite.externalId,
      expiresAt: invite.expiresAt,
    })
    const text = `Oi, ${firstName(candidate.name)}! A próxima etapa da vaga ${opening.title} é a ${stage.name}. ${trialHints[kind]} Faça até ${formatLocal(invite.expiresAt, this.ctx.hours)} por este link: ${invite.link}`
    const delivered = await this.steps.send(loaded, text)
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
