import { z } from 'zod'
import { runAgentStep } from '../agents/actions.js'
import type { Viewer } from '../core/types.js'
import {
  AGENT,
  FLOW,
  firstName,
  type LoadedApplication,
  RecruitingError,
  type RecruitingContext,
} from './context.js'
import { messagePrompt, messageSystem } from './prompts.js'
import type { Application, OpeningDraft } from './types.js'

const feedbackOutputSchema = z.object({ feedback: z.string().min(1) })

export class FunnelService {
  constructor(private readonly ctx: RecruitingContext) {}

  async move(viewer: Viewer, id: string, toStage: string, note?: string | null): Promise<Application> {
    const { application, opening } = await this.ctx.requireApplication(viewer, id)
    if (application.status !== 'active') {
      throw new RecruitingError('invalid_state', 'the application is not active')
    }
    const from = this.ctx.stageOf(opening, application.stage)
    const to = this.ctx.stageOf(opening, toStage)
    await this.ctx.requireAct(viewer, opening, this.ctx.ownerToAct(from))
    if (to.key === 'offer') this.ctx.requirePeopleTeam(viewer)
    const who = await this.ctx.nameOf(viewer.personId)
    await this.ctx.event(
      id,
      viewer.personId,
      'moved',
      `${who} moveu de ${from.name} para ${to.name}${note ? `: ${note}` : ''}`,
      { from: from.key, to: to.key },
    )
    return this.ctx.deps.store.updateApplication(id, { stage: to.key })
  }

  async reject(
    viewer: Viewer,
    id: string,
    input: { reason: string; feedback?: string | null },
  ): Promise<Application> {
    const loaded = await this.ctx.requireApplication(viewer, id)
    const { application, opening } = loaded
    if (application.status !== 'active') {
      throw new RecruitingError('invalid_state', 'the application is not active')
    }
    const stage = this.ctx.stageOf(opening, application.stage)
    await this.ctx.requireAct(viewer, opening, this.ctx.ownerToAct(stage))
    const feedback = input.feedback?.trim() || (await this.writeFeedback(loaded, input.reason))
    const who = await this.ctx.nameOf(viewer.personId)
    await this.ctx.event(
      id,
      viewer.personId,
      'rejected',
      `${who} reprovou em ${stage.name}: ${input.reason}`,
      {
        stage: stage.key,
      },
    )
    return this.ctx.deps.store.updateApplication(id, {
      status: 'rejected',
      rejectedAt: this.ctx.now().toISOString(),
      rejectedStage: stage.key,
      rejectionReason: input.reason,
      rejectedBy: viewer.personId,
      feedback,
      feedbackStatus: 'pending',
    })
  }

  async writeFeedback(
    { application, opening, candidate }: LoadedApplication,
    reason: string,
  ): Promise<string> {
    const { gateway, actions } = this.ctx.deps
    const output = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'rejection_feedback',
      subjectRef: `application:${application.id}`,
      recordedInput: { applicationId: application.id, reason },
      call: {
        feature: 'recruiting.rejection_feedback',
        system: messageSystem(),
        prompt: messagePrompt({
          draft: opening.draft as OpeningDraft,
          stage: this.ctx.stageOf(opening, application.stage),
          firstName: firstName(candidate.name),
          channel: 'email',
          conversation: [],
          purpose: `Tell the candidate they will not move on in this opening. The reason: ${reason}. Be kind and concrete, and return the message as feedback.`,
        }),
        schema: feedbackOutputSchema,
        effort: 'low',
      },
    })
    return output.feedback
  }

  async restore(
    viewer: Viewer,
    id: string,
    input: { toStage: string; reason: string },
  ): Promise<Application> {
    this.ctx.requirePeopleTeam(viewer)
    const { application, opening } = await this.ctx.requireApplication(viewer, id)
    if (application.status !== 'rejected') {
      throw new RecruitingError('invalid_state', 'the application is not rejected')
    }
    if (application.feedbackStatus === 'sent') {
      throw new RecruitingError('invalid_state', 'the candidate already got the feedback')
    }
    const to = this.ctx.stageOf(opening, input.toStage)
    if (application.rejectedBy === null) {
      await this.ctx.deps.flows.addLesson({
        flow: FLOW,
        step: 'screening',
        scopeRef: `opening:${opening.id}`,
        kind: 'correction',
        lesson: `The agent rejected a candidate at ${application.rejectedStage} for "${application.rejectionReason}", and a person moved them back because: ${input.reason}`,
        authorId: viewer.personId,
      })
    }
    const who = await this.ctx.nameOf(viewer.personId)
    await this.ctx.event(
      id,
      viewer.personId,
      'restored',
      `${who} trouxe de volta para ${to.name}: ${input.reason}`,
      {
        to: to.key,
      },
    )
    return this.ctx.deps.store.updateApplication(id, {
      status: 'active',
      stage: to.key,
      rejectedAt: null,
      rejectedStage: null,
      rejectionReason: null,
      rejectedBy: null,
      feedback: null,
      feedbackStatus: null,
    })
  }

  async hire(viewer: Viewer, id: string): Promise<Application> {
    this.ctx.requirePeopleTeam(viewer)
    const { application } = await this.ctx.requireApplication(viewer, id)
    if (application.status !== 'active' || application.stage !== 'offer') {
      throw new RecruitingError('invalid_state', 'only an application at the offer stage is hired')
    }
    const who = await this.ctx.nameOf(viewer.personId)
    await this.ctx.event(id, viewer.personId, 'hired', `${who} marcou a contratação`)
    return this.ctx.deps.store.updateApplication(id, { status: 'hired' })
  }

  async sendFeedback(viewer: Viewer, openingId: string, applicationIds: string[]): Promise<number> {
    const { store, flows, messenger } = this.ctx.deps
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, openingId)
    const pending = await store.listApplications({ openingId: opening.id, feedbackStatus: 'pending' })
    const chosen = pending.filter((a) => applicationIds.includes(a.id))
    await flows.recordApproval({
      flow: FLOW,
      point: 'send_feedback',
      subjectRef: `opening:${opening.id}`,
      decision: 'approved',
      reason: `${chosen.length} devolutivas`,
      decidedBy: viewer.personId,
    })
    for (const application of chosen) {
      const body = application.feedback as string
      const { externalId } = await messenger.send({
        channel: 'email',
        to: application.candidate.email,
        subject: opening.title,
        body,
      })
      await store.addMessage({
        applicationId: application.id,
        channel: 'email',
        direction: 'outbound',
        body,
        externalId,
      })
      await store.updateApplication(application.id, { feedbackStatus: 'sent' })
      await this.ctx.event(application.id, viewer.personId, 'feedback_sent', 'Devolutiva enviada por e-mail')
    }
    return chosen.length
  }
}
