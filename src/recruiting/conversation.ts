import { createHash } from 'node:crypto'
import { z } from 'zod'
import { runAgentStep } from '../agents/actions.js'
import { escapeSlack } from '../careers/reviews/slack.js'
import type { Viewer } from '../core/types.js'
import { isPeopleTeam } from '../flows/policy.js'
import type { Stage } from '../flows/types.js'
import { currentTheme } from '../theme/index.js'
import { answerLesson, type CandidateAnswer, parseAnswerLesson } from './candidate-answers.js'
import { phoneDigits, samePhone } from './channels/whatsapp.js'
import {
  AGENT,
  agentReader,
  FLOW,
  firstName,
  type LoadedApplication,
  logFailure,
  type PolicyDraft,
  type RecruitingContext,
  RecruitingError,
  viewerReader,
} from './context.js'
import { emailSender } from './email-sender.js'
import { withoutEmoji } from './emoji.js'
import type { FunnelService } from './funnel.js'
import type { EmailFacts, EmailReply } from './mailboxes.js'
import { ChannelUnavailableError, type TrialProvider } from './ports.js'
import { messagePrompt, messageSystem, strangerSystem, teamQuestionRule } from './prompts.js'
import { formatLocal, freeSlots } from './slots.js'
import { type PreviewedTrial, TrialsService } from './trials/invites.js'
import { FixedWindowLimiter } from './trials/rate-limit.js'
import type { TrialPlan } from './trials/store.js'
import type {
  Application,
  ApplicationEvent,
  CandidateMessage,
  Interview,
  Opening,
  OpeningDraft,
  ReplyDraft,
} from './types.js'

const conversationOutputSchema = z.object({
  reply: z.string().min(1),
  decision: z.enum(['continue', 'advance', 'reject']),
  reason: z.string().min(1),
  teamQuestion: z.string().trim().min(1).max(400).nullable(),
})

const strangerOutputSchema = z.object({ reply: z.string().min(1) })

const STRANGER_REPLIES_PER_DAY = 2
export const ALL_STRANGER_REPLIES_PER_DAY = 200

export type HiredMessage = {
  body: string
  externalId: string
  channel: 'whatsapp' | 'email'
  sentAt?: string | null
  automatic?: boolean
  from?: string
  sameDomain?: boolean
}

const draftSchema = z.object({
  answer: z.string().min(1),
  gap: z.string().min(1).nullable().catch(null),
  sources: z.array(z.object({ policyId: z.string(), title: z.string(), section: z.string() })).min(1),
})

const draftOf = (value: unknown): PolicyDraft | null => {
  const parsed = draftSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export function teamQuestionsOf(events: readonly ApplicationEvent[]) {
  const answers = new Map(
    events
      .filter((event) => event.type === 'team_answer')
      .map((event) => [String(event.data.questionId), String(event.data.answer)]),
  )
  return events
    .filter((event) => event.type === 'team_question')
    .map((event) => ({
      id: event.id,
      question: String(event.data.question),
      at: event.occurredAt,
      answer: answers.get(event.id) ?? null,
      draft: draftOf(event.data.draft),
    }))
}

export function openTeamQuestions(events: readonly ApplicationEvent[]) {
  return teamQuestionsOf(events).filter((question) => question.answer === null)
}

const interviewMinutes: Record<string, number> = { people_interview: 60, leader_interview: 45 }

export const recordingNotice =
  'Esta conversa será gravada e transcrita para apoiar a avaliação da sua candidatura. Só o time de Gente e quem participa da entrevista têm acesso à gravação, que fica guardada com criptografia e é apagada junto com o histórico da sua candidatura. Se preferir que a conversa não seja gravada, avise no começo da entrevista ou responda a este convite.'

export function inviteDescription(stageName: string, openingTitle: string, recorded: boolean): string {
  return [`Etapa ${stageName} da vaga ${openingTitle}.`, ...(recorded ? [recordingNotice] : [])].join('\n\n')
}
const DAY = 24 * 60 * 60 * 1000
const REMIND_BEFORE = DAY
const REMIND_UNTIL = 60 * 60 * 1000

export function bookingFailure(error: unknown): string {
  if (error instanceof RecruitingError && error.code === 'no_slot')
    return 'ninguém tinha horário livre nos próximos 14 dias'
  if (error instanceof RecruitingError && error.message === 'nobody to run this interview')
    return 'a etapa não tem quem entreviste'
  return 'a agenda não respondeu'
}
const WHATSAPP_WINDOW = DAY

export function firstContact(name: string, openingTitle: string, orgName: string) {
  const first = firstName(name)
  return {
    text: `Oi, ${first}! Aqui é do recrutamento da ${orgName}, sobre a sua candidatura para a vaga ${openingTitle}. Tenho algumas perguntas rápidas para seguir com o processo. Pode responder por aqui?`,
    template: { name: 'recruiting_first_contact', language: 'pt_BR', params: [first, openingTitle] },
  }
}

export function interviewTime(name: string, stageName: string, openingTitle: string, when: string) {
  const first = firstName(name)
  return {
    text: `Oi, ${first}! A etapa ${stageName} da sua candidatura para a vaga ${openingTitle} está marcada para ${when}. O convite com o link está no seu e-mail. Se o horário não der, responda esta mensagem.`,
    template: {
      name: 'recruiting_interview_time',
      language: 'pt_BR',
      params: [first, stageName, openingTitle, when],
    },
  }
}

const whatsappOpen = (history: readonly CandidateMessage[]) =>
  history.some(
    (message) =>
      message.channel === 'whatsapp' &&
      message.direction === 'inbound' &&
      Date.now() - Date.parse(message.sentAt) < WHATSAPP_WINDOW,
  )

type Templated = ReturnType<typeof firstContact>

type Content = string | { text: string; closedWindow: Templated }

type Outgoing = {
  channel: CandidateMessage['channel']
  body: string
  template?: Templated['template']
}

export class ConversationService {
  readonly trials: TrialsService
  private readonly strangerReplies = new FixedWindowLimiter(ALL_STRANGER_REPLIES_PER_DAY, WHATSAPP_WINDOW)
  private hiredHandler: ((applicationId: string, message: HiredMessage) => Promise<void>) | null = null
  private hiredHandBack: ((applicationId: string) => Promise<void>) | null = null
  private hiredOpen: ((applicationId: string) => Promise<boolean>) | null = null
  private emailFacts: ((externalId: string) => Promise<EmailFacts | null>) | null = null
  private candidateNotice: ((personId: string, text: string) => Promise<unknown>) | null = null

  constructor(
    private readonly ctx: RecruitingContext,
    private readonly funnel: FunnelService,
    trials: TrialProvider,
  ) {
    this.trials = new TrialsService(ctx, trials, {
      send: async (loaded, text, byEmail) =>
        !(await this.held(loaded)) &&
        this.deliver(
          loaded,
          await ctx.deps.store.listMessages(agentReader('message_candidate'), loaded.application.id),
          text,
          null,
          byEmail,
        ),
      advance: async (loaded, stage, reason) => {
        if (await this.held(loaded)) return this.leaveToPerson(loaded, stage, reason)
        await this.advanceFrom(loaded, stage, reason)
      },
      reject: async (loaded, stage, reason) => {
        if (await this.held(loaded)) return this.leaveToPerson(loaded, stage, reason)
        await this.rejectAt(loaded, stage, reason)
      },
    })
  }

  private async held(loaded: LoadedApplication): Promise<boolean> {
    if (loaded.application.takenOverBy) return true
    const fresh = await this.ctx.deps.store.getApplication(loaded.application.id)
    return Boolean(fresh?.takenOverBy)
  }

  private async leaveToPerson(loaded: LoadedApplication, stage: Stage, reason: string): Promise<void> {
    await this.ctx.event(
      loaded.application.id,
      null,
      'left_to_person',
      `${stage.name}: ${reason} A IA não moveu porque Gente está com a conversa.`,
      { stage: stage.key },
    )
  }

  async entered(loaded: LoadedApplication, plan?: TrialPlan, byEmail = false): Promise<void> {
    if (await this.held(loaded)) return
    if (this.ctx.stageOf(loaded.opening, loaded.application.stage).trial)
      await this.trials.invite(loaded, plan, byEmail)
  }

  trialText(loaded: LoadedApplication, stage: Stage, trial: PreviewedTrial): string {
    return this.trials.preview(loaded, stage, trial)
  }

  async takeOver(viewer: Viewer, id: string): Promise<Application> {
    this.ctx.requirePeopleTeam(viewer)
    const { application } = await this.ctx.requireApplication(viewer, id)
    if (application.takenOverBy === viewer.personId) return application
    return this.hold(application.id, viewer.personId)
  }

  private async hold(applicationId: string, personId: string): Promise<Application> {
    await this.ctx.deps.store.dropReplyDraft(applicationId)
    const held = await this.ctx.deps.store.updateApplication(applicationId, {
      takenOverBy: personId,
      takenOverAt: this.ctx.now().toISOString(),
    })
    await this.ctx.event(
      applicationId,
      personId,
      'taken_over',
      `${await this.ctx.nameOf(personId)} assumiu a conversa. A IA não escreve para esta pessoa até devolverem.`,
    )
    return held
  }

  async handBack(viewer: Viewer, id: string): Promise<Application> {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    if (!loaded.application.takenOverBy) {
      throw new RecruitingError('invalid_state', 'the agent already holds this conversation')
    }
    const application = await this.ctx.deps.store.updateApplication(id, {
      takenOverBy: null,
      takenOverAt: null,
    })
    await this.ctx.event(
      id,
      viewer.personId,
      'handed_back',
      `${await this.ctx.nameOf(viewer.personId)} devolveu a conversa para a IA.`,
    )
    if (application.status === 'hired') {
      if (this.hiredHandBack) await this.hiredHandBack(id)
      return (await this.ctx.deps.store.getApplication(id)) as Application
    }
    if (application.status !== 'active') return application
    const back = { ...loaded, application }
    const stage = this.ctx.stageOf(back.opening, application.stage)
    if (stage.owner !== 'agent') return application
    const history = await this.ctx.deps.store.listMessages(agentReader('conversation'), id)
    const last = history.at(-1)
    if (last?.direction === 'inbound') {
      if (!(await this.answerableEmail(back, last))) return application
      await this.converse(
        back,
        'A person from the people team talked to the candidate and handed the conversation back to you. Keep what the person agreed with the candidate and answer the last message of the candidate.',
      )
    } else if (stage.trial) {
      await this.trials.invite(back)
    }
    return (await this.ctx.deps.store.getApplication(id)) as Application
  }

  async writeAsPerson(viewer: Viewer, id: string, text: string): Promise<CandidateMessage> {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    const history = await this.ctx.deps.store.listMessages(agentReader('message_candidate'), id)
    const message = await this.deliver(loaded, history, text, viewer.personId)
    if (loaded.application.takenOverBy !== viewer.personId) await this.hold(id, viewer.personId)
    return message
  }

  async codingNotice(viewer: Viewer, id: string) {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    const reader = agentReader('message_candidate')
    const [notice, history, email] = await Promise.all([
      this.trials.noticePreview(loaded),
      this.ctx.deps.store.listMessages(reader, id),
      this.ctx.deps.store.readApplicantContact(reader, id, 'email'),
    ])
    return {
      ...notice,
      whatsappClosed: loaded.candidate.hasPhone && !whatsappOpen(history),
      hasEmail: Boolean(email),
    }
  }

  async sendCodingNotice(viewer: Viewer, id: string, byEmail = false): Promise<void> {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    const history = await this.ctx.deps.store.listMessages(agentReader('message_candidate'), id)
    if (loaded.candidate.hasPhone && !whatsappOpen(history) && !byEmail)
      throw new RecruitingError('invalid_state', 'the WhatsApp window is closed')
    await this.trials.notify(
      loaded,
      { personId: viewer.personId, name: await this.ctx.nameOf(viewer.personId) },
      (text) => this.deliver(loaded, history, text, viewer.personId, byEmail),
    )
  }

  private async callLinkReach(loaded: LoadedApplication) {
    const history = await this.ctx.deps.store.listMessages(
      agentReader('message_candidate'),
      loaded.application.id,
    )
    const waitsReply = loaded.candidate.hasPhone && !whatsappOpen(history)
    if (waitsReply && loaded.application.takenOverBy)
      throw new RecruitingError('invalid_state', 'the WhatsApp window is closed and a person holds the talk')
    return { history, waitsReply }
  }

  async previewCallLink(viewer: Viewer, id: string, until: string) {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    const text = await this.trials.previewCallLink(loaded, until)
    const { waitsReply } = await this.callLinkReach(loaded)
    return { text: waitsReply ? null : text, waitsReply }
  }

  async renewCallLink(viewer: Viewer, id: string, until: string): Promise<{ sent: boolean }> {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    const { history, waitsReply } = await this.callLinkReach(loaded)
    const sent = await this.trials.renewCallLink(
      loaded,
      { personId: viewer.personId, name: await this.ctx.nameOf(viewer.personId) },
      waitsReply ? null : until,
      async (text) =>
        waitsReply
          ? this.deliver(loaded, history, text)
          : Boolean(await this.deliver(loaded, history, text, viewer.personId)),
    )
    return { sent }
  }

  async recordPersonMessage(
    applicationId: string,
    input: { channel: 'whatsapp' | 'email'; body: string; externalId: string; personId: string },
    options: { hold?: boolean } = {},
  ): Promise<void> {
    const { store } = this.ctx.deps
    if (await store.hasMessage(input.externalId)) return
    await store.addMessage({
      applicationId,
      channel: input.channel,
      direction: 'outbound',
      body: input.body,
      externalId: input.externalId,
      sentBy: input.personId,
    })
    if (options.hold === false) return
    const application = await store.getApplication(applicationId)
    if (application && !application.takenOverBy) await this.hold(applicationId, input.personId)
  }

  async contact(viewer: Viewer, id: string, purpose?: string): Promise<Application> {
    const loaded = await this.ctx.requireApplication(viewer, id)
    const { application, opening } = loaded
    if (application.status !== 'active') {
      throw new RecruitingError('invalid_state', 'the application is not active')
    }
    await this.ctx.requireAct(
      viewer,
      opening,
      this.ctx.ownerToAct(this.ctx.stageOf(opening, application.stage)),
    )
    if (application.takenOverBy) {
      throw new RecruitingError('invalid_state', 'a person of the people team holds this conversation')
    }
    await this.converse(loaded, purpose ?? 'Start the conversation for this stage.')
    return (await this.ctx.deps.store.getApplication(id)) as Application
  }

  async start(loaded: LoadedApplication): Promise<void> {
    const stage = this.ctx.stageOf(loaded.opening, loaded.application.stage)
    if (stage.owner !== 'agent' || (await this.held(loaded))) return
    const step = stage.trial
      ? this.trials.invite(loaded).then(() => undefined)
      : this.converse(loaded, 'The candidate passed the screening. Start the conversation for this stage.')
    await step.catch(async (error) => {
      if (error instanceof ChannelUnavailableError && error.channel === 'email')
        await this.ctx.event(
          loaded.application.id,
          null,
          'contact_failed',
          'O e-mail para a pessoa candidata não saiu: quem abriu a vaga precisa conectar o Gmail na Colmeia.',
        )
      throw error
    })
  }

  onHiredMessage(handler: (applicationId: string, message: HiredMessage) => Promise<void>): void {
    this.hiredHandler = handler
  }

  onHiredHandBack(handler: (applicationId: string) => Promise<void>): void {
    this.hiredHandBack = handler
  }

  readEmailFactsWith(read: (externalId: string) => Promise<EmailFacts | null>): void {
    this.emailFacts = read
  }

  onCandidateNotice(send: (personId: string, text: string) => Promise<unknown>): void {
    this.candidateNotice = send
  }

  async receiveEmail(applicationId: string, reply: EmailReply): Promise<void> {
    const { store } = this.ctx.deps
    const loaded = await this.ctx.loadApplication(applicationId)
    if (!loaded) return
    const registered = await store.readApplicantContact(
      agentReader('inbound_match'),
      loaded.application.id,
      'email',
    )
    const sender = emailSender(registered, reply)
    if (sender === 'colleague') return
    if (sender === 'person' && !reply.automatic) {
      await this.receiveMessage(applicationId, {
        channel: 'email',
        body: reply.body,
        externalId: reply.externalId,
      })
      return
    }
    await store.addMessage({
      applicationId,
      channel: 'email',
      direction: 'inbound',
      body: reply.body,
      externalId: reply.externalId,
    })
    if (sender === 'elsewhere') await this.warnElsewhere(loaded, reply.body)
  }

  private async warnElsewhere({ application, opening, candidate }: LoadedApplication, body: string) {
    const owner = application.takenOverBy ?? opening.peoplePartnerId ?? opening.requestedBy
    if (!this.candidateNotice || !owner) return
    await this.candidateNotice(
      owner,
      `*${escapeSlack(candidate.name)}* escreveu por e-mail na vaga ${escapeSlack(opening.title)}, de um endereço que não é o cadastrado, e a IA não respondeu: "${escapeSlack(body.slice(0, 300))}"`,
    ).catch(logFailure('candidate notice', application.id))
  }

  private async answerableEmail(
    { application }: LoadedApplication,
    message: CandidateMessage,
  ): Promise<boolean> {
    if (message.channel !== 'email' || !message.externalId?.startsWith('gmail:')) return true
    const facts = this.emailFacts ? await this.emailFacts(message.externalId).catch(() => null) : null
    if (!facts || facts.automatic) return false
    const registered = await this.ctx.deps.store.readApplicantContact(
      agentReader('inbound_match'),
      application.id,
      'email',
    )
    return emailSender(registered, facts) === 'person'
  }

  onHiredOpen(check: (applicationId: string) => Promise<boolean>): void {
    this.hiredOpen = check
  }

  async followsHired(applicationId: string): Promise<boolean> {
    if (!this.hiredHandler || !this.hiredOpen) return false
    return this.hiredOpen(applicationId)
  }

  async receiveHired(applicationId: string, message: HiredMessage): Promise<void> {
    if (!this.hiredHandler || (await this.ctx.deps.store.hasMessage(message.externalId))) return
    await this.hiredHandler(applicationId, message)
  }

  async receiveFromCandidate(input: {
    channel: 'whatsapp' | 'email'
    from: string
    body: string
    externalId: string
  }): Promise<string | null> {
    const { store } = this.ctx.deps
    if (await store.hasMessage(input.externalId)) return null
    const reader = agentReader('inbound_match')
    const found =
      input.channel === 'email'
        ? await store.activeApplicationIdsByContact(reader, { email: input.from })
        : (await store.activeApplicationIdsByContact(reader, { phone: input.from })).filter(
            (row) => row.phone !== null && samePhone(row.phone, input.from),
          )
    const target = found[0]
    if (target) {
      await this.receiveMessage(target.id, input)
      return target.id
    }
    if (input.channel !== 'whatsapp') return null
    const hired = (await store.activeApplicationIdsByContact(reader, { phone: input.from }, 'hired')).find(
      (row) => row.phone !== null && samePhone(row.phone, input.from),
    )
    if (hired && this.hiredHandler) {
      await this.hiredHandler(hired.id, {
        body: input.body,
        externalId: input.externalId,
        channel: 'whatsapp',
      })
      return hired.id
    }
    await this.answerStranger(input.from, input.body)
    return null
  }

  private async answerStranger(from: string, body: string): Promise<void> {
    const { gateway, actions, messenger } = this.ctx.deps
    const subjectRef = `whatsapp:${createHash('sha256').update(phoneDigits(from)).digest('hex').slice(0, 24)}`
    const since = this.ctx.now().getTime() - WHATSAPP_WINDOW
    const recent = (await actions.list(subjectRef, ['stranger_reply'])).filter(
      (action) => action.error === null && Date.parse(action.occurredAt) > since,
    )
    if (recent.length >= STRANGER_REPLIES_PER_DAY) return
    if (this.strangerReplies.hit('all', this.ctx.now().getTime()) > 0) return
    const output = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'stranger_reply',
      subjectRef,
      recordedInput: { length: body.length },
      recordedOutput: () => ({ replied: true }),
      call: {
        feature: 'recruiting.stranger_reply',
        system: strangerSystem((await currentTheme()).name),
        prompt: `Message from the sender:\n${body.slice(0, 1000)}`,
        schema: strangerOutputSchema,
        effort: 'low',
      },
    })
    await messenger.send({ channel: 'whatsapp', to: from, body: withoutEmoji(output.reply) })
  }

  async receiveMessage(
    id: string,
    input: { channel: 'whatsapp' | 'email'; body: string; externalId?: string | null },
  ): Promise<Application> {
    const loaded = await this.ctx.loadApplication(id)
    if (!loaded) throw new RecruitingError('not_found', 'application not found')
    const { application, opening } = loaded
    await this.ctx.deps.store.addMessage({
      applicationId: id,
      channel: input.channel,
      direction: 'inbound',
      body: input.body,
      externalId: input.externalId ?? null,
    })
    const stage = this.ctx.stageOf(opening, application.stage)
    if (application.status !== 'active' || application.takenOverBy) return application
    if (stage.owner !== 'agent') {
      await this.converse(loaded, await this.personStagePurpose(loaded, stage))
      return (await this.ctx.deps.store.getApplication(id)) as Application
    }
    if (stage.trial && (await this.trials.resendLink(loaded))) {
      return (await this.ctx.deps.store.getApplication(id)) as Application
    }
    await this.converse(
      loaded,
      stage.trial
        ? 'The candidate already got the link to take this stage on another page, and the result comes from there. Answer the last message of the candidate about the process, and never grade or decide here.'
        : 'Answer the last message of the candidate.',
    )
    return (await this.ctx.deps.store.getApplication(id)) as Application
  }

  private async personStagePurpose({ application }: LoadedApplication, stage: Stage): Promise<string> {
    const booked = (await this.ctx.deps.store.listInterviews(application.id)).filter(
      (i) =>
        i.status === 'scheduled' && i.stage === stage.key && Date.parse(i.endsAt) > this.ctx.now().getTime(),
    )
    return [
      `A person from the team runs the stage ${stage.name}, not you.`,
      booked.length
        ? `It is scheduled for ${booked.map((i) => formatLocal(i.startsAt, this.ctx.hours)).join(' and ')}, and the invite with the link went to the candidate's e-mail. Tell the candidate this time if the conversation does not show it yet.`
        : 'The team will contact the candidate about the next step.',
      'Answer the last message of the candidate about the process only. Never ask screening questions, grade or decide here. If the candidate cannot make the time, say the team will propose another one.',
    ].join(' ')
  }

  private async deliver(
    loaded: LoadedApplication,
    history: CandidateMessage[],
    text: Content,
    sentBy?: null,
    byEmail?: boolean,
  ): Promise<boolean>
  private async deliver(
    loaded: LoadedApplication,
    history: CandidateMessage[],
    text: string,
    sentBy: string,
    byEmail?: boolean,
  ): Promise<CandidateMessage>
  private async deliver(
    loaded: LoadedApplication,
    history: CandidateMessage[],
    content: Content,
    sentBy: string | null = null,
    byEmail = false,
  ): Promise<boolean | CandidateMessage> {
    const { opening, candidate } = loaded
    const text = typeof content === 'string' ? content : content.text
    const closed = !whatsappOpen(history)
    const emailed =
      byEmail &&
      closed &&
      Boolean(
        await this.ctx.deps.store.readApplicantContact(
          agentReader('message_candidate'),
          loaded.application.id,
          'email',
        ),
      )
    const channel = candidate.hasPhone && !emailed ? 'whatsapp' : 'email'
    const template =
      channel === 'whatsapp' && closed
        ? typeof content === 'string'
          ? firstContact(candidate.name, opening.title, (await currentTheme()).name)
          : content.closedWindow
        : null
    if (template && sentBy) {
      throw new RecruitingError(
        'invalid_state',
        'WhatsApp only takes the first contact template until the candidate writes back',
      )
    }
    const stored = await this.send(loaded, history, {
      channel,
      body: template?.text ?? (sentBy ? text : withoutEmoji(text)),
      template: template?.template,
      sentBy,
    })
    return sentBy ? stored : template === null
  }

  private async send(
    loaded: LoadedApplication,
    history: CandidateMessage[],
    message: Outgoing & { sentBy: string | null },
  ): Promise<CandidateMessage> {
    const externalId = await this.dispatch(loaded, history, message)
    return this.record(loaded, message, externalId)
  }

  private record(
    { application }: LoadedApplication,
    { channel, body, sentBy }: Outgoing & { sentBy: string | null },
    externalId: string,
  ): Promise<CandidateMessage> {
    return this.ctx.deps.store.addMessage({
      applicationId: application.id,
      channel,
      direction: 'outbound',
      body,
      externalId,
      sentBy,
    })
  }

  private async dispatch(
    { application, opening }: LoadedApplication,
    history: CandidateMessage[],
    { channel, body, template }: Outgoing,
  ): Promise<string> {
    const { store, messenger } = this.ctx.deps
    const to = await store.readApplicantContact(
      agentReader('message_candidate'),
      application.id,
      channel === 'whatsapp' ? 'phone' : 'email',
    )
    if (!to) throw new RecruitingError('invalid_state', 'the candidate has no contact for this channel')
    const lastEmail = history.findLast((m) => m.channel === 'email' && m.direction === 'outbound')
    const { externalId } = await messenger.send({
      channel,
      to,
      subject: opening.title,
      body,
      template,
      senderId: opening.requestedBy,
      thread: lastEmail?.externalId ?? null,
    })
    return externalId
  }

  private async converse(loaded: LoadedApplication, purpose: string): Promise<void> {
    if (await this.held(loaded)) return
    const { store, gateway, actions } = this.ctx.deps
    const { application, opening, candidate } = loaded
    const stage = this.ctx.stageOf(opening, application.stage)
    const channel = candidate.hasPhone ? 'whatsapp' : 'email'
    const history = await store.listMessages(agentReader('conversation'), application.id)
    const lessons = await this.ctx.lessons(opening, 'conversation')
    const waiting = openTeamQuestions(await store.listEvents(application.id))
    const output = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'conversation',
      subjectRef: `application:${application.id}`,
      recordedInput: {
        applicationId: application.id,
        stage: stage.key,
        messageIds: history.map((m) => m.id),
      },
      recordedOutput: ({ decision, reason, teamQuestion }) => ({ decision, reason, teamQuestion }),
      call: {
        feature: 'recruiting.conversation',
        system: messageSystem(),
        prompt: [
          messagePrompt({
            draft: opening.draft as OpeningDraft,
            stage,
            firstName: firstName(candidate.name),
            channel,
            conversation: history.map((m) => ({
              direction: m.direction,
              body: m.body,
              byPerson: m.sentBy !== null,
            })),
            purpose,
          }),
          teamQuestionRule,
          waiting.length
            ? `Already left for the people team and still without an answer, so never write them again in teamQuestion:\n${waiting.map((q) => `- ${q.question}`).join('\n')}`
            : '',
          lessons.length
            ? `Instructions from the people team for this opening:\n${lessons.map((l) => `- ${l}`).join('\n')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
        schema: conversationOutputSchema,
        effort: 'low',
      },
    })
    const alreadyWaiting = await store.dropReplyDraft(application.id)
    const fixedFirstContact =
      channel === 'whatsapp' &&
      output.decision === 'continue' &&
      !history.some((message) => message.direction === 'inbound')
    const needsApproval = !fixedFirstContact && (await this.ctx.approvalOf(opening)).conversation
    if (needsApproval) {
      if (await this.held(loaded)) return
      await store.saveReplyDraft({
        applicationId: application.id,
        stage: stage.key,
        body: withoutEmoji(output.reply),
        decision: output.decision,
        reason: output.reason,
      })
      if (!alreadyWaiting) await this.askForReplyApproval(loaded)
    } else await this.deliver(loaded, history, output.reply)
    const question = output.teamQuestion
    if (question && !waiting.some((open) => open.question === question)) {
      const draft = await this.policyDraft(question)
      await this.ctx.event(
        application.id,
        null,
        'team_question',
        `Pergunta para Gente: ${question}`,
        draft ? { question, draft } : { question },
      )
    }
    if (!needsApproval) await this.applyDecision(loaded, stage, output)
  }

  private async applyDecision(
    loaded: LoadedApplication,
    stage: Stage,
    { decision, reason }: Pick<ReplyDraft, 'decision' | 'reason'>,
  ): Promise<void> {
    if (stage.owner !== 'agent' || stage.trial || decision === 'continue') return
    if (decision === 'reject') return this.rejectAt(loaded, stage, reason)
    await this.advanceFrom(loaded, stage, reason)
  }

  private async askForReplyApproval({ application, opening, candidate }: LoadedApplication): Promise<void> {
    await this.ctx.event(
      application.id,
      null,
      'reply_waiting',
      'A IA escreveu uma resposta e espera o ok de Gente',
    )
    if (!this.candidateNotice || !opening.peoplePartnerId) return
    const { baseUrl } = this.ctx.deps
    const link = baseUrl ? `\n${baseUrl}/conversations?c=${application.id}` : ''
    await this.candidateNotice(
      opening.peoplePartnerId,
      `A resposta da IA para *${escapeSlack(candidate.name)}*, na vaga ${escapeSlack(opening.title)}, espera seu ok.${link}`,
    ).catch(logFailure('reply notice', application.id))
  }

  async waitingReply(viewer: Viewer, { application, candidate }: LoadedApplication) {
    if (!isPeopleTeam(viewer) || application.status !== 'active') return null
    const { store } = this.ctx.deps
    const reader = viewerReader(viewer, 'reply_approval')
    const draft = await store.readReplyDraft(reader, application.id)
    if (!draft) return null
    const history = candidate.hasPhone ? await store.listMessages(reader, application.id) : []
    const windowClosed = candidate.hasPhone && !whatsappOpen(history)
    return {
      id: draft.id,
      body: draft.body,
      channel: candidate.hasPhone && !windowClosed ? ('whatsapp' as const) : ('email' as const),
      windowClosed,
      at: draft.createdAt,
    }
  }

  async approveReply(
    viewer: Viewer,
    id: string,
    { draftId, text }: { draftId: string; text: string },
  ): Promise<CandidateMessage> {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    const { store, flows } = this.ctx.deps
    const draft = await store.readReplyDraft(viewerReader(viewer, 'reply_approval'), id)
    if (draft?.id !== draftId || !(await store.claimReplyDraft(id, draftId))) {
      throw new RecruitingError('invalid_state', 'this reply is not waiting anymore')
    }
    const history = await store.listMessages(agentReader('message_candidate'), id)
    const outgoing = {
      channel:
        loaded.candidate.hasPhone && whatsappOpen(history) ? ('whatsapp' as const) : ('email' as const),
      body: text,
      sentBy: null,
    }
    const externalId = await this.dispatch(loaded, history, outgoing).catch(async (error: unknown) => {
      await store.releaseReplyDraft(draftId)
      throw error
    })
    await store.dropReplyDraft(id, draftId)
    const message = await this.record(loaded, outgoing, externalId)
    const edited = text !== draft.body
    const who = await this.ctx.nameOf(viewer.personId)
    await this.ctx.event(
      id,
      viewer.personId,
      'reply_approved',
      edited ? `${who} ajustou e liberou a resposta da IA` : `${who} liberou a resposta da IA`,
      { edited },
    )
    await flows.recordApproval({
      flow: FLOW,
      point: 'send_reply',
      subjectRef: `application:${id}`,
      decision: 'approved',
      reason: edited ? 'resposta ajustada' : 'resposta lida',
      decidedBy: viewer.personId,
    })
    await this.applyApprovedDecision(id, draft).catch(async (error: unknown) => {
      logFailure('decision after an approved reply', id)(error)
      await this.ctx.event(
        id,
        null,
        'decision_failed',
        'A resposta saiu, mas a IA não conseguiu mover a candidatura. Mova por aqui.',
      )
    })
    return message
  }

  private async applyApprovedDecision(id: string, draft: ReplyDraft): Promise<void> {
    if (draft.decision === 'continue') return
    const loaded = await this.ctx.loadApplication(id)
    if (!loaded || loaded.application.status !== 'active' || loaded.application.stage !== draft.stage) return
    const stage = this.ctx.stageOf(loaded.opening, draft.stage)
    if (loaded.application.takenOverBy) return this.leaveToPerson(loaded, stage, draft.reason)
    await this.applyDecision(loaded, stage, draft)
  }

  async discardReply(viewer: Viewer, id: string, draftId: string): Promise<void> {
    this.ctx.requirePeopleTeam(viewer)
    await this.ctx.requireApplication(viewer, id)
    if (!(await this.ctx.deps.store.dropReplyDraft(id, draftId))) {
      throw new RecruitingError('invalid_state', 'this reply is not waiting anymore')
    }
    await this.ctx.event(
      id,
      viewer.personId,
      'reply_discarded',
      `${await this.ctx.nameOf(viewer.personId)} descartou a resposta da IA`,
    )
  }

  private async policyDraft(question: string): Promise<PolicyDraft | null> {
    try {
      return (await this.ctx.deps.policies?.draftForCandidate(question)) ?? null
    } catch {
      return null
    }
  }

  async answerTeamQuestion(viewer: Viewer, id: string, questionId: string, answer: string): Promise<void> {
    this.ctx.requirePeopleTeam(viewer)
    const loaded = await this.ctx.requireApplication(viewer, id)
    const events = await this.ctx.deps.store.listEvents(id)
    const asked = events.find((event) => event.id === questionId && event.type === 'team_question')
    if (!asked) throw new RecruitingError('not_found', 'question not found')
    if (events.some((event) => event.type === 'team_answer' && event.data.questionId === questionId)) {
      throw new RecruitingError('invalid_state', 'the question already has an answer')
    }
    const question = String(asked.data.question)
    const who = await this.ctx.nameOf(viewer.personId)
    await this.ctx.event(id, viewer.personId, 'team_answer', `${who} respondeu: ${answer}`, {
      questionId,
      answer,
    })
    await this.ctx.deps.flows.addLesson({
      flow: FLOW,
      step: 'conversation',
      scopeRef: `opening:${loaded.opening.id}`,
      kind: 'instruction',
      lesson: answerLesson(question, answer),
      authorId: viewer.personId,
    })
    if (loaded.application.status !== 'active') return
    await this.converse(
      loaded,
      `The people team answered the question the candidate left for them ("${question}"): ${answer} Pass on only what the people team said, in your own words, without adding any fact they did not write, and go on with the stage.`,
    )
  }

  async candidateAnswers(
    viewer: Viewer,
    openingId: string,
  ): Promise<(CandidateAnswer & { scopeRef: string })[]> {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, openingId)
    const chain = await this.ctx.chainOf(opening)
    const lessons = await this.ctx.deps.flows.listLessons({
      flow: FLOW,
      step: 'conversation',
      scopeRefs: chain.map((id) => `opening:${id}`),
      limit: 100,
    })
    const names = new Map<string, Promise<string>>()
    const nameOf = (personId: string) => {
      const known = names.get(personId)
      if (known) return known
      const pending = this.ctx.nameOf(personId)
      names.set(personId, pending)
      return pending
    }
    const answers = await Promise.all(
      lessons.map(async (lesson) => {
        const parsed = parseAnswerLesson(lesson.lesson)
        if (!parsed) return null
        return {
          id: lesson.id,
          ...parsed,
          at: lesson.createdAt,
          by: lesson.authorId ? await nameOf(lesson.authorId) : null,
          edited: lesson.kind === 'correction',
          scopeRef: lesson.scopeRef,
        }
      }),
    )
    return answers.filter((entry) => entry !== null)
  }

  async changeCandidateAnswer(
    viewer: Viewer,
    openingId: string,
    answerId: string,
    answer: string,
  ): Promise<CandidateAnswer[]> {
    const saved = await this.requireCandidateAnswer(viewer, openingId, answerId)
    await this.ctx.deps.flows.deleteLessons([saved.id])
    await this.ctx.deps.flows.addLesson({
      flow: FLOW,
      step: 'conversation',
      scopeRef: saved.scopeRef,
      kind: 'correction',
      lesson: answerLesson(saved.question, answer),
      authorId: viewer.personId,
    })
    return this.candidateAnswers(viewer, openingId)
  }

  async removeCandidateAnswer(
    viewer: Viewer,
    openingId: string,
    answerId: string,
  ): Promise<CandidateAnswer[]> {
    const saved = await this.requireCandidateAnswer(viewer, openingId, answerId)
    await this.ctx.deps.flows.deleteLessons([saved.id])
    return this.candidateAnswers(viewer, openingId)
  }

  private async requireCandidateAnswer(viewer: Viewer, openingId: string, answerId: string) {
    const saved = (await this.candidateAnswers(viewer, openingId)).find((entry) => entry.id === answerId)
    if (!saved) throw new RecruitingError('not_found', 'answer not found')
    return saved
  }

  private async rejectAt(loaded: LoadedApplication, stage: Stage, reason: string): Promise<void> {
    const { application } = loaded
    await this.ctx.event(application.id, null, 'rejected', `IA encerrou em ${stage.name}: ${reason}`, {
      stage: stage.key,
    })
    const [feedback, pendingFeedback] = await Promise.all([
      this.funnel.writeFeedback(loaded, reason),
      this.ctx.pendingFeedback(loaded.opening),
    ])
    await this.ctx.deps.store.updateApplication(application.id, {
      status: 'rejected',
      rejectedAt: this.ctx.now().toISOString(),
      rejectedStage: stage.key,
      rejectionReason: reason,
      feedback,
      ...pendingFeedback,
    })
  }

  private async advanceFrom(loaded: LoadedApplication, stage: Stage, reason: string): Promise<void> {
    const { application, opening } = loaded
    const next = opening.stages[opening.stages.findIndex((s) => s.key === stage.key) + 1]
    if (!next) return
    await this.ctx.event(
      application.id,
      null,
      'moved',
      `IA moveu de ${stage.name} para ${next.name}: ${reason}`,
      {
        from: stage.key,
        to: next.key,
      },
    )
    const moved = {
      ...loaded,
      application: await this.ctx.deps.store.updateApplication(application.id, { stage: next.key }),
    }
    if (next.schedulesInterview) {
      await this.book(moved, null, {}).catch(async (error) => {
        logFailure('booking', application.id)(error)
        await this.ctx
          .event(
            application.id,
            null,
            'interview_booking_failed',
            `IA não conseguiu marcar ${next.name}: ${bookingFailure(error)}`,
            { stage: next.key },
          )
          .catch(logFailure('booking event', application.id))
      })
    }
    if (next.trial) await this.trials.invite(moved).catch(logFailure('trial invite', application.id))
  }

  private interviewersFor(opening: Opening, stage: Stage, extra: string[] = []): string[] {
    const owner = stage.owner === 'leader' ? opening.hiringManagerId : opening.peoplePartnerId
    return [...new Set([...(owner ? [owner] : []), ...extra])]
  }

  private async freeTimes(opening: Opening, stage: Stage, extraInterviewers: string[] = []) {
    if (!stage.schedulesInterview) throw new RecruitingError('invalid_state', 'this stage has no interview')
    const interviewers = this.interviewersFor(opening, stage, extraInterviewers)
    if (interviewers.length === 0) throw new RecruitingError('invalid_state', 'nobody to run this interview')
    const from = this.ctx.now()
    const busy = await this.ctx.deps.calendar.busy(
      interviewers,
      from.toISOString(),
      new Date(from.getTime() + 14 * DAY).toISOString(),
    )
    return {
      interviewers,
      slots: freeSlots({
        busy,
        from: new Date(from.getTime() + 2 * 60 * 60 * 1000),
        days: 14,
        durationMinutes: interviewMinutes[stage.key] ?? 60,
        hours: this.ctx.hours,
      }),
    }
  }

  async slots(viewer: Viewer, id: string, extraInterviewers: string[] = []) {
    const { application, opening } = await this.ctx.requireApplication(viewer, id)
    return this.freeTimes(opening, this.ctx.stageOf(opening, application.stage), extraInterviewers)
  }

  async schedule(
    viewer: Viewer,
    id: string,
    input: { startsAt?: string; extraInterviewers?: string[] } = {},
  ): Promise<Interview> {
    const loaded = await this.ctx.requireApplication(viewer, id)
    const { application, opening } = loaded
    if (application.status !== 'active') {
      throw new RecruitingError('invalid_state', 'the application is not active')
    }
    await this.ctx.requireAct(
      viewer,
      opening,
      this.ctx.ownerToAct(this.ctx.stageOf(opening, application.stage)),
    )
    return this.book(loaded, viewer.personId, input)
  }

  private async book(
    { application, opening, candidate }: LoadedApplication,
    actorId: string | null,
    input: { startsAt?: string; extraInterviewers?: string[] },
  ): Promise<Interview> {
    const { store, calendar } = this.ctx.deps
    const stage = this.ctx.stageOf(opening, application.stage)
    const { interviewers, slots } = await this.freeTimes(opening, stage, input.extraInterviewers)
    const wanted = input.startsAt ? Date.parse(input.startsAt) : null
    const slot = wanted === null ? slots[0] : slots.find((s) => Date.parse(s.startsAt) === wanted)
    if (!slot) throw new RecruitingError('no_slot', 'no free time for everyone at that time')
    const guestEmail = await store.readApplicantContact(
      agentReader('schedule_interview'),
      application.id,
      'email',
    )
    const recording = this.ctx.deps.recording ?? null
    const { eventId, meetingUrl } = await calendar.createEvent({
      title: `${stage.name} · ${opening.title} · ${candidate.name}`,
      description: inviteDescription(stage.name, opening.title, recording !== null),
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      organizerPersonId: opening.requestedBy,
      attendeePersonIds: interviewers,
      guestEmails: [
        ...(guestEmail ? [guestEmail] : []),
        ...(recording?.guestEmail ? [recording.guestEmail] : []),
      ],
    })
    const interview = await store.addInterview({
      applicationId: application.id,
      stage: stage.key,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      interviewerIds: interviewers,
      calendarEventId: eventId,
      meetingUrl,
    })
    const when = formatLocal(slot.startsAt, this.ctx.hours)
    const recorded = recording
      ? ' A conversa será gravada para apoiar a avaliação; se preferir que não seja, é só avisar.'
      : ''
    const body = `Oi, ${firstName(candidate.name)}! Marcamos a etapa ${stage.name} da vaga ${opening.title} para ${when}. O convite com o link chegou no seu e-mail.${recorded} Se o horário não der, responda esta mensagem.`
    await this.deliver(
      { application, opening, candidate },
      await store.listMessages(agentReader('message_candidate'), application.id),
      { text: body, closedWindow: interviewTime(candidate.name, stage.name, opening.title, when) },
    )
    await this.ctx.event(
      application.id,
      actorId,
      'interview_scheduled',
      `${stage.name} marcada para ${when}`,
      {
        interviewId: interview.id,
        startsAt: slot.startsAt,
      },
    )
    return interview
  }

  async syncInterviewTimes(): Promise<void> {
    for (const interview of await this.ctx.deps.store.upcomingInterviews(this.ctx.now())) {
      await this.syncInterviewTime(interview).catch(logFailure('interview time', interview.id))
    }
  }

  private async syncInterviewTime(interview: Interview & { organizerId: string }): Promise<void> {
    const { store, calendar } = this.ctx.deps
    const current = await calendar.eventTime(interview.organizerId, interview.calendarEventId)
    if (!current) return
    if (current.cancelled) {
      await this.cancelled(interview)
      return
    }
    if (Date.parse(current.startsAt) !== Date.parse(interview.startsAt)) {
      await store.setInterviewTime(interview.id, current.startsAt, current.endsAt)
    }
    await this.remind(interview, current.startsAt)
    const told = (await store.listEvents(interview.applicationId))
      .filter(
        (e) =>
          (e.type === 'interview_scheduled' || e.type === 'interview_rescheduled') &&
          e.data.interviewId === interview.id,
      )
      .at(-1)?.data.startsAt
    if (typeof told !== 'string' || Date.parse(told) === Date.parse(current.startsAt)) return
    const loaded = await this.ctx.loadApplication(interview.applicationId)
    if (!loaded || loaded.application.status !== 'active') return
    const { candidate, opening } = loaded
    const stage = opening.stages.find((s) => s.key === interview.stage)
    const stageName = stage?.name ?? interview.stage
    const when = formatLocal(current.startsAt, this.ctx.hours)
    await this.deliver(
      loaded,
      await store.listMessages(agentReader('message_candidate'), interview.applicationId),
      {
        text: `Oi, ${firstName(candidate.name)}! A etapa ${stageName} da vaga ${opening.title} mudou de horário: agora é ${when}. O link continua o mesmo do convite no seu e-mail. Se o novo horário não der, responda esta mensagem.`,
        closedWindow: interviewTime(candidate.name, stageName, opening.title, when),
      },
    )
    await this.ctx.event(
      interview.applicationId,
      null,
      'interview_rescheduled',
      `Etapa ${stageName} remarcada para ${when}`,
      { interviewId: interview.id, startsAt: current.startsAt },
    )
  }

  private async cancelled(interview: Interview): Promise<void> {
    await this.ctx.deps.store.cancelInterview(interview.id)
    const loaded = await this.ctx.loadApplication(interview.applicationId)
    const stageName = loaded?.opening.stages.find((s) => s.key === interview.stage)?.name ?? interview.stage
    await this.ctx.event(
      interview.applicationId,
      null,
      'interview_cancelled',
      `${stageName} foi desmarcada na agenda`,
      { interviewId: interview.id },
    )
  }

  private async remind(interview: Interview, startsAt: string): Promise<void> {
    const { store } = this.ctx.deps
    const left = Date.parse(startsAt) - this.ctx.now().getTime()
    if (left > REMIND_BEFORE || left < REMIND_UNTIL) return
    const events = await store.listEvents(interview.applicationId)
    if (events.some((e) => e.type === 'interview_reminded' && e.data.interviewId === interview.id)) return
    const loaded = await this.ctx.loadApplication(interview.applicationId)
    if (!loaded || loaded.application.status !== 'active') return
    const { candidate, opening } = loaded
    const stageName = opening.stages.find((s) => s.key === interview.stage)?.name ?? interview.stage
    const when = formatLocal(startsAt, this.ctx.hours)
    await this.deliver(
      loaded,
      await store.listMessages(agentReader('message_candidate'), interview.applicationId),
      {
        text: `Oi, ${firstName(candidate.name)}! Passando para lembrar: a etapa ${stageName} da vaga ${opening.title} é ${when}. O link está no convite do seu e-mail. Se não puder, responda esta mensagem que a gente remarca.`,
        closedWindow: interviewTime(candidate.name, stageName, opening.title, when),
      },
    )
    await this.ctx.event(
      interview.applicationId,
      null,
      'interview_reminded',
      `Lembrou ${firstName(candidate.name)} da ${stageName}`,
      {
        interviewId: interview.id,
      },
    )
  }
}
