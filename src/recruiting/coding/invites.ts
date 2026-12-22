import type { Viewer } from '../../core/types.js'
import type { Stage } from '../../flows/types.js'
import { type LoadedApplication, logFailure, type RecruitingContext, RecruitingError } from '../context.js'
import type { ConversationService } from '../conversation.js'
import type { FunnelService } from '../funnel.js'
import { type CodingPlan, type CodingService, expiryFor } from './service.js'
import type { CodingStore, InviteSource } from './store.js'

export const MAX_INVITES = 30

export type Invitable = {
  applicationId: string
  candidateName: string
  openingTitle: string
  stageName: string
  waiting: boolean
  whatsappClosed: boolean
  hasEmail: boolean
}

export type InviteOutcome = 'sent' | 'waiting_reply' | 'held' | 'started' | 'closed' | 'not_told' | 'failed'
export type InviteResult = { applicationId: string; outcome: InviteOutcome }

const codingStageOf = (stages: readonly Stage[]) => stages.findIndex((stage) => stage.trial === 'coding')

export function invitableOf(source: InviteSource, now: Date): Invitable | null {
  const target = codingStageOf(source.stages)
  const current = source.stages.findIndex((stage) => stage.key === source.stage)
  if (target < 0 || current < 0 || current > target) return null
  const waiting = source.trialStatus === 'invited' && Date.parse(source.expiresAt ?? '') > now.getTime()
  if (source.started && source.trialStatus === 'invited') return null
  if (source.trialStatus === 'done') return null
  return {
    applicationId: source.applicationId,
    candidateName: source.candidateName,
    openingTitle: source.openingTitle,
    stageName: source.stages[current]?.name ?? '',
    waiting,
    whatsappClosed: source.whatsappClosed,
    hasEmail: source.hasEmail,
  }
}

export class CodingInvites {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly store: CodingStore,
    private readonly coding: CodingService,
    private readonly conversation: ConversationService,
    private readonly funnel: FunnelService,
  ) {}

  async people(): Promise<Invitable[]> {
    const now = this.ctx.now()
    return (await this.store.inviteSources(now)).flatMap((source) => invitableOf(source, now) ?? [])
  }

  async preview(viewer: Viewer, applicationId: string, plan: CodingPlan) {
    await this.coding.checkPlan(plan)
    const { loaded, stage } = await this.target(viewer, applicationId)
    const now = this.ctx.now().toISOString()
    return {
      locale: plan.locale,
      text: this.conversation.trialText(loaded, stage, {
        ...plan,
        expiresAt: expiryFor(now, plan.scheduledAt).toISOString(),
      }),
    }
  }

  async invite(
    viewer: Viewer,
    applicationIds: readonly string[],
    plan: CodingPlan,
    byEmail = false,
  ): Promise<InviteResult[]> {
    await this.coding.checkPlan(plan)
    const results: InviteResult[] = []
    for (const applicationId of applicationIds) {
      const outcome = await this.inviteOne(viewer, applicationId, plan, byEmail).catch((error: unknown) => {
        if (error instanceof RecruitingError && error.code === 'invalid_state') return 'closed' as const
        logFailure('coding invite', applicationId)(error)
        return 'failed' as const
      })
      results.push({ applicationId, outcome })
    }
    return results
  }

  private async target(viewer: Viewer, applicationId: string) {
    const loaded = await this.ctx.requireApplication(viewer, applicationId)
    const { application, opening } = loaded
    const target = codingStageOf(opening.stages)
    const current = opening.stages.findIndex((stage) => stage.key === application.stage)
    const stage = opening.stages[target]
    if (application.status !== 'active' || !stage || current > target)
      throw new RecruitingError('invalid_state', 'the application is not before the coding stage')
    return { loaded, stage, arrived: current === target }
  }

  private async inviteOne(
    viewer: Viewer,
    applicationId: string,
    plan: CodingPlan,
    byEmail: boolean,
  ): Promise<InviteOutcome> {
    const { loaded, stage, arrived } = await this.target(viewer, applicationId)
    if (loaded.application.takenOverBy && !arrived) return 'held'
    const before = arrived ? await this.trialAt(applicationId, stage) : undefined
    if (before?.status === 'done') return 'started'
    if (before?.status === 'invited' && Date.parse(before.expiresAt) > this.ctx.now().getTime()) {
      if (await this.coding.hasStarted(before.id)) return 'started'
      await this.coding.setPlan(before.id, plan)
      try {
        await this.conversation.sendCodingNotice(viewer, applicationId, byEmail)
      } catch (error) {
        if (error instanceof RecruitingError && error.code === 'invalid_state') return 'not_told'
        throw error
      }
    } else if (loaded.application.takenOverBy) return 'held'
    else if (arrived) await this.conversation.entered(loaded, plan, byEmail)
    else await this.funnel.move(viewer, applicationId, stage.key, null, plan, byEmail)
    const after = await this.trialAt(applicationId, stage)
    if (after?.status !== 'invited') return 'failed'
    return after.linkSentAt ? 'sent' : 'waiting_reply'
  }

  private trialAt(applicationId: string, stage: Stage) {
    return this.ctx.deps.store.getTrial(applicationId, stage.key)
  }
}
