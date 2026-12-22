import { z } from 'zod'
import { runAgentStep } from '../agents/actions.js'
import type { Viewer } from '../core/types.js'
import {
  AGENT,
  agentReader,
  FLOW,
  firstName,
  type LoadedApplication,
  logFailure,
  type RecruitingContext,
  RecruitingError,
} from './context.js'
import { messagePrompt, messageSystem } from './prompts.js'
import type { TrialPlan } from './trials/store.js'
import type { Application, ApplicationEvent, CandidateMessage, Opening, OpeningDraft } from './types.js'

const feedbackOutputSchema = z.object({ feedback: z.string().min(1) })

const WHATSAPP_WINDOW = 24 * 60 * 60 * 1000

type MessageChannel = CandidateMessage['channel']

type WhatsAppMiss = 'no_phone' | 'window_closed' | 'failed'

type FeedbackDelivery = { channels: MessageChannel[]; whatsappMissed: WhatsAppMiss | null }

const channelNames: Record<MessageChannel, string> = { whatsapp: 'WhatsApp', email: 'e-mail' }

const missReasons: Record<WhatsAppMiss, string> = {
  no_phone: 'a pessoa não deixou telefone',
  window_closed: 'a pessoa não escreveu no WhatsApp nas últimas 24 horas',
  failed: 'o WhatsApp não entregou a mensagem',
}

function feedbackSentSummary({ channels, whatsappMissed }: FeedbackDelivery): string {
  const sent = `Devolutiva enviada ${channels.map((channel) => `por ${channelNames[channel]}`).join(' e ')}`
  return whatsappMissed ? `${sent}, porque ${missReasons[whatsappMissed]}` : sent
}

export function isUndoable(event: ApplicationEvent, application: Application): boolean {
  return (
    event.actorId === null &&
    (event.type === 'rejected' || (event.type === 'screened' && event.data.passed === false)) &&
    application.status === 'rejected' &&
    application.rejectedBy === null &&
    application.feedbackStatus !== 'sent'
  )
}

const UNDO_FOR = 10_000
const STUCK_AFTER = 10 * 60 * 1000

const feedbackSubject = (opening: Opening) => `Sua candidatura para ${opening.title}`

const feedbackIsLeaving = () =>
  new RecruitingError('invalid_state', 'the feedback is on its way to the candidate')

export type FunnelHooks = {
  onRestored?: (loaded: LoadedApplication) => Promise<void>
  onMoved?: (
    loaded: LoadedApplication,
    movedBy: string,
    trialPlan?: TrialPlan,
    byEmail?: boolean,
  ) => Promise<void>
  onHired?: (applicationId: string, hiredBy: string) => Promise<void>
}

export class FunnelService {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly hooks: FunnelHooks = {},
  ) {}

  async move(
    viewer: Viewer,
    id: string,
    toStage: string,
    note?: string | null,
    trialPlan?: TrialPlan,
    byEmail = false,
  ): Promise<Application> {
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
    await this.ctx.deps.store.dropReplyDraft(id)
    await this.hooks
      .onMoved?.({ ...loaded, application: moved }, viewer.personId, trialPlan, byEmail)
      .catch(logFailure('stage entry', id))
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
    const pendingFeedback = await this.ctx.pendingFeedback(opening)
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
      ...pendingFeedback,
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
    const restored = await this.ctx.deps.store.updateUnlessFeedbackLeft(application, {
      status: 'active',
      stage: to.key,
      rejectedAt: null,
      rejectedStage: null,
      rejectionReason: null,
      rejectedBy: null,
      feedback: null,
      feedbackStatus: null,
      feedbackDueAt: null,
      feedbackApprovedBy: null,
    })
    if (!restored) throw feedbackIsLeaving()
    await this.ctx.deps.store.dropReplyDraft(id)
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
    return restored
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
    const loaded = await this.ctx.requireApplication(viewer, application.id)
    this.ctx.requirePeopleTeam(viewer)
    if (!isUndoable(event, application)) {
      throw new RecruitingError('invalid_state', 'this activity cannot be undone')
    }
    const toStage =
      event.type === 'screened'
        ? this.ctx.stageAfterScreening(loaded.opening).key
        : (application.rejectedStage as string)
    return this.bringBack(viewer, loaded, toStage, 'a pessoa desfez a reprovação feita pela IA')
  }

  async keepCandidate(viewer: Viewer, id: string): Promise<Application> {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    const { application, opening } = loaded
    if (application.status !== 'rejected' || application.feedbackStatus !== 'pending') {
      throw new RecruitingError('invalid_state', 'no feedback is waiting for this application')
    }
    const next = this.ctx.stageAfterScreening(opening)
    const at = opening.stages.findIndex((stage) => stage.key === application.rejectedStage)
    const toStage = at < opening.stages.indexOf(next) ? next.key : (application.rejectedStage as string)
    return this.bringBack(viewer, loaded, toStage, 'Gente leu a devolutiva e decidiu não reprovar')
  }

  private async bringBack(
    viewer: Viewer,
    { application, opening, candidate }: LoadedApplication,
    toStage: string,
    reason: string,
  ): Promise<Application> {
    const restored = await this.restore(viewer, application.id, { toStage, reason })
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

  async waitingFeedback(viewer: Viewer, openingId: string) {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, openingId)
    const [pending, approval] = await Promise.all([
      this.ctx.deps.store.listApplications({ openingId: opening.id, feedbackStatus: 'pending' }),
      this.ctx.approvalOf(opening),
    ])
    const failed = new Set(
      (
        await this.ctx.deps.store.listOpeningEvents(opening.id, { types: ['feedback_failed'], limit: 200 })
      ).map((event) => event.applicationId),
    )
    return {
      approval: approval.feedback,
      channel: opening.feedbackChannel,
      subject: feedbackSubject(opening),
      openingTitle: opening.title,
      items: pending
        .filter((application) => application.feedback && !application.feedbackClaimedAt)
        .map((application) => ({
          id: application.id,
          candidateName: application.candidate.name,
          stage:
            opening.stages.find((stage) => stage.key === application.rejectedStage)?.name ??
            application.rejectedStage,
          score: application.score,
          reason: application.rejectionReason,
          byAgent: application.rejectedBy === null,
          text: application.feedback,
          rejectedAt: application.rejectedAt,
          sendsAt: application.feedbackDueAt,
          approved: application.feedbackApprovedBy !== null,
          failed: application.feedbackDueAt === null && failed.has(application.id),
        })),
    }
  }

  async approveFeedback(viewer: Viewer, id: string, text: string): Promise<Application> {
    const { application, opening } = await this.requireWaitingFeedback(viewer, id)
    const { store, flows } = this.ctx.deps
    const edited = text !== application.feedback
    const approved = await store.updateUnlessFeedbackLeft(application, {
      feedback: text,
      feedbackApprovedBy: viewer.personId,
      feedbackDueAt: new Date(this.ctx.now().getTime() + UNDO_FOR).toISOString(),
    })
    if (!approved) throw feedbackIsLeaving()
    await flows.recordApproval({
      flow: FLOW,
      point: 'send_feedback',
      subjectRef: `application:${id}`,
      decision: 'approved',
      reason: edited ? `devolutiva ajustada em ${opening.title}` : `devolutiva lida em ${opening.title}`,
      decidedBy: viewer.personId,
    })
    return approved
  }

  async holdFeedback(viewer: Viewer, id: string): Promise<Application> {
    const { application, opening } = await this.requireWaitingFeedback(viewer, id)
    const held = await this.ctx.deps.store.updateUnlessFeedbackLeft(
      application,
      await this.ctx.pendingFeedback(opening),
    )
    if (!held) throw feedbackIsLeaving()
    return held
  }

  private async requireWaitingFeedback(viewer: Viewer, id: string): Promise<LoadedApplication> {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    if (loaded.application.feedbackStatus !== 'pending') {
      throw new RecruitingError('invalid_state', 'no feedback is waiting for this application')
    }
    return loaded
  }

  async sendDueFeedback(): Promise<number> {
    const { store } = this.ctx.deps
    let sent = 0
    const now = this.ctx.now()
    for (const id of await store.releaseStuckFeedback(new Date(now.getTime() - STUCK_AFTER))) {
      await this.ctx.event(
        id,
        null,
        'feedback_failed',
        'Não deu para confirmar se a devolutiva saiu. Ela voltou para a lista de Gente.',
      )
    }
    for (const application of await store.dueFeedback(now)) {
      const opening = await store.getOpening(application.openingId)
      if (!opening || !application.feedbackDueAt) continue
      const approvedBy = application.feedbackApprovedBy
      if (!approvedBy && (await this.ctx.approvalOf(opening)).feedback) {
        await store.stopFeedbackOnItsOwn(application.id, application.feedbackDueAt)
        continue
      }
      if (!(await store.claimFeedback(application.id, application.feedbackDueAt, now))) continue
      const delivery = await this.deliverFeedback(opening, application).catch(async (error: unknown) => {
        logFailure('candidate feedback', application.id)(error)
        await store.updateApplication(application.id, { feedbackApprovedBy: null, feedbackClaimedAt: null })
        await this.ctx.event(
          application.id,
          null,
          'feedback_failed',
          'A devolutiva não saiu. Ela voltou para a lista de Gente.',
        )
        return null
      })
      if (!delivery) continue
      await store.updateApplication(application.id, { feedbackStatus: 'sent', feedbackClaimedAt: null })
      await this.ctx.event(
        application.id,
        approvedBy,
        'feedback_sent',
        feedbackSentSummary(delivery),
        delivery.whatsappMissed
          ? { channels: delivery.channels, whatsappMissed: delivery.whatsappMissed }
          : { channels: delivery.channels },
      )
      sent++
    }
    return sent
  }

  private async deliverFeedback(opening: Opening, application: Application): Promise<FeedbackDelivery> {
    const { store } = this.ctx.deps
    const reader = agentReader('candidate_feedback')
    const body = application.feedback as string
    const record = async (channel: MessageChannel, externalId: string) => {
      await store
        .addMessage({
          applicationId: application.id,
          channel,
          direction: 'outbound',
          body,
          externalId,
        })
        .catch(logFailure('record of a sent feedback', application.id))
    }
    const byEmail = async () => {
      const to = await store.readApplicantContact(reader, application.id, 'email')
      if (!to) throw new RecruitingError('invalid_state', 'the candidate has no e-mail')
      const { externalId } = await this.ctx.deps.messenger.send({
        channel: 'email',
        to,
        subject: feedbackSubject(opening),
        body,
        senderId: opening.requestedBy,
      })
      await record('email', externalId)
    }
    const tryWhatsApp = async (): Promise<WhatsAppMiss | null> => {
      const candidate = await store.getApplicant(application.id)
      if (!candidate?.hasPhone) return 'no_phone'
      const history = await store.listMessages(reader, application.id)
      const now = this.ctx.now().getTime()
      const windowOpen = history.some(
        (m) =>
          m.channel === 'whatsapp' &&
          m.direction === 'inbound' &&
          now - Date.parse(m.sentAt) < WHATSAPP_WINDOW,
      )
      if (!windowOpen) return 'window_closed'
      const to = await store.readApplicantContact(reader, application.id, 'phone')
      if (!to) return 'no_phone'
      const { externalId } = await this.ctx.deps.messenger.send({
        channel: 'whatsapp',
        to,
        body,
        senderId: opening.requestedBy,
      })
      await record('whatsapp', externalId)
      return null
    }
    const byWhatsApp = () =>
      tryWhatsApp().catch((error: unknown): WhatsAppMiss => {
        logFailure('feedback by whatsapp', application.id)(error)
        return 'failed'
      })
    if (opening.feedbackChannel === 'email') {
      await byEmail()
      return { channels: ['email'], whatsappMissed: null }
    }
    if (opening.feedbackChannel === 'whatsapp_and_email') {
      await byEmail()
      const missed = await byWhatsApp()
      return { channels: missed ? ['email'] : ['whatsapp', 'email'], whatsappMissed: missed }
    }
    const missed = await byWhatsApp()
    if (!missed) return { channels: ['whatsapp'], whatsappMissed: null }
    await byEmail()
    return { channels: ['email'], whatsappMissed: missed }
  }
}
