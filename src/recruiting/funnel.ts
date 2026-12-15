import { z } from 'zod'
import { runAgentStep } from '../agents/actions.js'
import type { Viewer } from '../core/types.js'
import {
  AGENT,
  FLOW,
  firstName,
  type LoadedApplication,
  logFailure,
  type RecruitingContext,
  RecruitingError,
  viewerReader,
} from './context.js'
import { messagePrompt, messageSystem } from './prompts.js'
import type { Application, ApplicationEvent, OpeningDraft } from './types.js'

const feedbackOutputSchema = z.object({ feedback: z.string().min(1) })

export function isUndoable(event: ApplicationEvent, application: Application): boolean {
  return (
    event.actorId === null &&
    (event.type === 'rejected' || (event.type === 'screened' && event.data.passed === false)) &&
    application.status === 'rejected' &&
    application.rejectedBy === null &&
    application.feedbackStatus !== 'sent'
  )
}

export type FunnelHooks = {
  onRestored?: (loaded: LoadedApplication) => Promise<void>
  onMoved?: (loaded: LoadedApplication) => Promise<void>
  onHired?: (applicationId: string, hiredBy: string) => Promise<void>
}

export class FunnelService {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly hooks: FunnelHooks = {},
  ) {}

  async move(viewer: Viewer, id: string, toStage: string, note?: string | null): Promise<Application> {
    const loaded = await this.ctx.requireApplication(viewer, id)
    const { application, opening } = loaded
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
    const moved = await this.ctx.deps.store.updateApplication(id, { stage: to.key })
    await this.hooks.onMoved?.({ ...loaded, application: moved }).catch(logFailure('stage entry', id))
    return moved
  }

  async reject(
    viewer: Viewer,
    id: string,
    input: { reason?: string | null; feedback?: string | null },
  ): Promise<Application> {
    const loaded = await this.ctx.requireApplication(viewer, id)
    const { application, opening } = loaded
    if (application.status !== 'active') {
      throw new RecruitingError('invalid_state', 'the application is not active')
    }
    const stage = this.ctx.stageOf(opening, application.stage)
    await this.ctx.requireAct(viewer, opening, this.ctx.ownerToAct(stage))
    const who = await this.ctx.nameOf(viewer.personId)
    const reason = input.reason?.trim() || `${who} decidiu não seguir em ${stage.name}`
    const feedback = input.feedback?.trim() || (await this.writeFeedback(loaded, reason))
    await this.ctx.event(id, viewer.personId, 'rejected', `${who} reprovou em ${stage.name}: ${reason}`, {
      stage: stage.key,
    })
    return this.ctx.deps.store.updateApplication(id, {
      status: 'rejected',
      rejectedAt: this.ctx.now().toISOString(),
      rejectedStage: stage.key,
      rejectionReason: reason,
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

  async approveForOffer(viewer: Viewer, id: string): Promise<Application> {
    const { application, opening } = await this.ctx.requireApplication(viewer, id)
    const stage = this.ctx.stageOf(opening, application.stage)
    if (application.status !== 'active' || stage.owner !== 'leader') {
      throw new RecruitingError('invalid_state', 'only the leader stage approves for the offer')
    }
    await this.ctx.requireAct(viewer, opening, 'leader')
    const offer = this.ctx.stageOf(opening, 'offer')
    const who = await this.ctx.nameOf(viewer.personId)
    await this.ctx.event(id, viewer.personId, 'moved', `${who} aprovou para ${offer.name}`, {
      from: stage.key,
      to: offer.key,
    })
    return this.ctx.deps.store.updateApplication(id, { stage: offer.key })
  }

  async undoAgentRejection(viewer: Viewer, eventId: string): Promise<Application> {
    const event = await this.ctx.deps.store.getEvent(eventId)
    const application = event ? await this.ctx.deps.store.getApplication(event.applicationId) : undefined
    if (!event || !application) throw new RecruitingError('not_found', 'activity not found')
    const { opening, candidate } = await this.ctx.requireApplication(viewer, application.id)
    this.ctx.requirePeopleTeam(viewer)
    if (!isUndoable(event, application)) {
      throw new RecruitingError('invalid_state', 'this activity cannot be undone')
    }
    const toStage =
      event.type === 'screened'
        ? this.ctx.stageAfterScreening(opening).key
        : (application.rejectedStage as string)
    const restored = await this.restore(viewer, application.id, {
      toStage,
      reason: 'a pessoa desfez a reprovação feita pela IA',
    })
    if (this.hooks.onRestored && this.ctx.stageOf(opening, restored.stage).owner === 'agent') {
      await this.hooks
        .onRestored({ application: restored, opening, candidate })
        .catch(logFailure('contact after undo', restored.id))
    }
    return restored
  }

  async hire(viewer: Viewer, id: string): Promise<Application> {
    this.ctx.requirePeopleTeam(viewer)
    const { application } = await this.ctx.requireApplication(viewer, id)
    if (application.status !== 'active' || application.stage !== 'offer') {
      throw new RecruitingError('invalid_state', 'only an application at the offer stage is hired')
    }
    const who = await this.ctx.nameOf(viewer.personId)
    await this.ctx.event(id, viewer.personId, 'hired', `${who} marcou a contratação`)
    const hired = await this.ctx.deps.store.updateApplication(id, { status: 'hired' })
    await this.hooks.onHired?.(id, viewer.personId).catch(logFailure('hired', id))
    return hired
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
      const to = await store.readCandidateContact(
        viewerReader(viewer, 'candidate_feedback'),
        application.candidateId,
        'email',
      )
      if (!to) throw new RecruitingError('invalid_state', 'the candidate has no e-mail')
      const { externalId } = await messenger.send({
        channel: 'email',
        to,
        subject: opening.title,
        body,
        senderId: opening.requestedBy,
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
