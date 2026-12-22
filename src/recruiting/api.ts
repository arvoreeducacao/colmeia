import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { streamSSE } from 'hono/streaming'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { ModelGatewayError } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { FileReaderBusy } from '../files/isolated.js'
import { canAct, isPeopleTeam } from '../flows/policy.js'
import { recruitingTemplate } from '../flows/recruiting.js'
import { trialKindSchema } from '../flows/types.js'
import type { AssessmentsService } from './assessments.js'
import type { CandidateAnswer } from './candidate-answers.js'
import { inboundMessages, signatureIsValid, type WhatsAppConfig, WhatsAppError } from './channels/whatsapp.js'
import type { CodingTrialView } from './coding/service.js'
import { RecruitingError, viewerReader } from './context.js'
import { guidanceInputSchema, type InclusionService } from './inclusion.js'
import { messageKindSchema } from './message-approval.js'
import type { DraftListener } from './openings.js'
import { CalendarUnavailableError, ChannelUnavailableError, TrialUnavailableError } from './ports.js'
import type { RecruitingServices } from './services.js'
import type { OpeningSetupService } from './setup.js'
import { sourcesOf } from './sources.js'
import type { RecruitingStore, StageCount } from './store.js'
import {
  type Application,
  answersOf,
  applicationInputSchema,
  applicationQuestionsSchema,
  feedbackChannelSchema,
  intakeAnswerSchema,
  type Opening,
  openingDraftSchema,
  openingTextSchema,
  RESUME_FILE_BYTES,
} from './types.js'
import { type RecruitingViews, viewStatuses } from './views.js'

export type ConversationAdmission = {
  requestId: string
  steps: { key: string; name: string; status: string }[]
}

export type AdmissionLookup = (applicationId: string) => Promise<ConversationAdmission | null>

export type RecruitingApiDeps = {
  services: RecruitingServices
  store: RecruitingStore
  core: CoreStore
  views: RecruitingViews
  setup: OpeningSetupService
  assessments: AssessmentsService
  inclusion: InclusionService
  admissionOf?: AdmissionLookup
  codingTrialOf: (applicationId: string) => Promise<CodingTrialView | null>
}

const errorStatus: Record<RecruitingError['code'], ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
  duplicate: 409,
  no_slot: 409,
  in_use: 423,
  unprocessable: 422,
}

export function handleError(error: unknown) {
  if (error instanceof RecruitingError)
    return { status: errorStatus[error.code], body: { error: error.code } }
  if (
    error instanceof ChannelUnavailableError ||
    error instanceof CalendarUnavailableError ||
    error instanceof TrialUnavailableError ||
    error instanceof WhatsAppError
  )
    return { status: 503 as const, body: { error: 'channel_unavailable' } }
  if (error instanceof FileReaderBusy) return { status: 503 as const, body: { error: 'busy' } }
  if (error instanceof ModelGatewayError)
    return { status: 503 as const, body: { error: 'agent_unavailable' } }
  if (error instanceof z.ZodError) return { status: 400 as const, body: { error: 'invalid_input' } }
  throw error
}

function streamFailure(error: unknown): { status: number; error: string } {
  try {
    const handled = handleError(error)
    return { status: handled.status, error: handled.body.error }
  } catch {
    console.error('opening draft stream failed', error)
    return { status: 500, error: 'internal' }
  }
}

const requestSchema = z.object({
  text: z.string().trim().min(3).max(4000),
  hiringManagerId: z.uuid().optional(),
  teamId: z.uuid().nullable().optional(),
})
const managerBody = z.object({ managerId: z.uuid() })

const decisionSchema = z.object({
  decision: z.enum(['approve', 'request_changes']),
  reason: z.string().trim().max(2000).nullable().optional(),
})
const contactDecisionSchema = z.object({
  decision: z.enum(['accept', 'refuse']),
  name: z.string().min(1).max(200).nullable(),
  phone: z.string().min(1).max(200).nullable(),
})
const moveSchema = z.object({
  stage: z.string().min(1),
  note: z.string().trim().max(1000).nullable().optional(),
})
const rejectSchema = z.object({
  reason: z.string().trim().min(3).max(2000).optional(),
  feedback: z
    .union([z.boolean(), z.string().trim().max(4000)])
    .nullable()
    .optional(),
})
const trialSchema = z.object({
  kind: trialKindSchema,
  after: z.string().min(1).default('conversation'),
  minScore: z.number().min(0).max(10).nullable().default(7),
})
const askSchema = z.object({ text: z.string().trim().min(3).max(2000) })
const teamAnswerSchema = z.object({ answer: z.string().trim().min(2).max(1000) })

const publicAnswers = (answers: readonly CandidateAnswer[]): CandidateAnswer[] =>
  answers.map(({ id, question, answer, at, by, edited }) => ({ id, question, answer, at, by, edited }))
const personMessageSchema = z.object({ text: z.string().trim().min(1).max(4000) })
const holdView = (application: Application) => ({
  id: application.id,
  stage: application.stage,
  status: application.status,
  takenOverBy: application.takenOverBy,
  takenOverAt: application.takenOverAt,
})
const passRuleSchema = z.object({ rule: z.string().trim().min(1).max(200) })
const setupTestSchema = z.object({ sample: z.number().int().min(1).max(200).default(40) })
const feedbackChannelInputSchema = z.object({ channel: feedbackChannelSchema })
const listingInputSchema = z.object({ listed: z.boolean() })
const choiceSchema = z.object({ optionId: z.string().min(1).max(60) })
const restoreSchema = z.object({ stage: z.string().min(1), reason: z.string().trim().min(3).max(2000) })
const teachSchema = z.object({
  step: z.enum(['screening', 'conversation']),
  lesson: z.string().trim().min(3).max(2000),
})
const messageApprovalInputSchema = z.object({ kind: messageKindSchema, required: z.boolean().nullable() })
const approvedTextSchema = z.object({ text: z.string().trim().min(1).max(4000) })
const contactSchema = z.object({ purpose: z.string().trim().min(3).max(1000).optional() })
const inboundSchema = z.object({
  channel: z.enum(['whatsapp', 'email']),
  body: z.string().trim().min(1).max(4000),
})
const scheduleSchema = z.object({
  startsAt: z.iso.datetime().optional(),
  extraInterviewers: z.array(z.uuid()).max(5).optional(),
})
const pastDescriptionsSchema = z.object({
  items: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        teamName: z.string().trim().min(1).max(200).nullable().default(null),
        description: z.string().trim().min(20).max(20000),
        source: z.string().trim().min(1).max(60).default('import'),
      }),
    )
    .min(1)
    .max(500),
})

type NextAction =
  | { kind: 'awaiting_answers' }
  | { kind: 'awaiting_approval' }
  | { kind: 'changes_requested' }
  | { kind: 'feedback_pending'; count: number }
  | { kind: 'people_waiting'; count: number }
  | { kind: 'agent_working'; count: number }
  | { kind: 'none' }

function funnelOf(opening: Opening, counts: StageCount[], pendingFeedback: number) {
  const active = (stage: string) =>
    counts.filter((c) => c.stage === stage && c.status === 'active').reduce((sum, c) => sum + c.count, 0)
  const total = (status: string) =>
    counts.filter((c) => c.status === status).reduce((sum, c) => sum + c.count, 0)
  const stages = opening.stages.map((stage) => ({
    key: stage.key,
    name: stage.name,
    owner: stage.owner,
    passRule: stage.passRule,
    active: active(stage.key),
  }))
  const waitingPeople = stages.filter((s) => s.owner !== 'agent').reduce((sum, s) => sum + s.active, 0)
  const withAgent = stages.filter((s) => s.owner === 'agent').reduce((sum, s) => sum + s.active, 0)
  const next: NextAction =
    opening.status === 'intake'
      ? { kind: 'awaiting_answers' }
      : opening.status === 'awaiting_approval'
        ? { kind: 'awaiting_approval' }
        : opening.status === 'changes_requested'
          ? { kind: 'changes_requested' }
          : pendingFeedback > 0
            ? { kind: 'feedback_pending', count: pendingFeedback }
            : waitingPeople > 0
              ? { kind: 'people_waiting', count: waitingPeople }
              : withAgent > 0
                ? { kind: 'agent_working', count: withAgent }
                : { kind: 'none' }
  return {
    stages,
    rejected: total('rejected'),
    hired: total('hired'),
    pendingFeedback,
    next,
  }
}

const applicationCard = (
  application: Application & { candidate: { name: string; city: string | null } },
) => ({
  id: application.id,
  candidate: { name: application.candidate.name, city: application.candidate.city },
  source: application.source,
  stage: application.stage,
  status: application.status,
  score: application.score,
  screenedAt: application.screenedAt,
  rejectedStage: application.rejectedStage,
  rejectionReason: application.rejectionReason,
  rejectedByAgent: application.status === 'rejected' && application.rejectedBy === null,
  feedbackStatus: application.feedbackStatus,
  takenOverBy: application.takenOverBy,
  takenOverAt: application.takenOverAt,
  createdAt: application.createdAt,
})

export function createRecruitingApi({
  services,
  store,
  core,
  views,
  setup,
  assessments,
  inclusion,
  admissionOf,
  codingTrialOf,
}: RecruitingApiDeps): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 256 * 1024 }))

  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })

  const viewerOf = (c: { get(key: 'viewer'): Viewer }) => c.get('viewer')

  async function people(ids: (string | null)[]) {
    const unique = [...new Set(ids.filter((id): id is string => id !== null))]
    const found = await Promise.all(unique.map((id) => core.getPerson(id)))
    return new Map(
      found.flatMap((person) =>
        person ? [[person.id, { id: person.id, name: person.preferredName ?? person.name }] as const] : [],
      ),
    )
  }

  async function openingView(viewer: Viewer, opening: Opening) {
    const [counts, pending, names, subject] = await Promise.all([
      store.stageCounts([opening.id]),
      store.pendingFeedbackCounts([opening.id]),
      people([opening.hiringManagerId, opening.requestedBy, opening.peoplePartnerId]),
      services.context.subjectOf(opening, viewer),
    ])
    return {
      id: opening.id,
      slug: opening.slug,
      status: opening.status,
      title: opening.title,
      teamName: opening.teamName,
      headcount: opening.headcount,
      hiringManager: names.get(opening.hiringManagerId) ?? null,
      requestedBy: names.get(opening.requestedBy) ?? null,
      peoplePartner: opening.peoplePartnerId ? (names.get(opening.peoplePartnerId) ?? null) : null,
      requestText: opening.requestText,
      questions: opening.intake.questions,
      answers: opening.intake.answers,
      draft: opening.draft,
      stages: opening.stages.map((stage) => ({ key: stage.key, name: stage.name, owner: stage.owner })),
      publishedAt: opening.publishedAt,
      closedAt: opening.closedAt,
      createdAt: opening.createdAt,
      funnel: funnelOf(opening, counts.get(opening.id) ?? [], pending.get(opening.id) ?? 0),
      can: {
        approve: isPeopleTeam(viewer),
        actAsLeader: canAct(viewer, 'leader', subject),
      },
    }
  }

  api.get('/flow', (c) => c.json(recruitingTemplate))

  api.get('/openings', async (c) => {
    const status = z.enum(viewStatuses).default('open').parse(c.req.query('status'))
    return c.json(await views.list(viewerOf(c), status))
  })

  const wantsStream = (c: { req: { header(name: string): string | undefined } }) =>
    (c.req.header('accept') ?? '').includes('text/event-stream')

  function draftStream(
    c: Parameters<typeof streamSSE>[0],
    viewer: Viewer,
    run: (listen: DraftListener) => Promise<Opening>,
  ) {
    return streamSSE(c, async (stream) => {
      let writes = Promise.resolve()
      const listen: DraftListener = (field, value) => {
        writes = writes.then(() =>
          stream.writeSSE({ event: 'draft', data: JSON.stringify({ field, value }) }),
        )
      }
      try {
        const opening = await run(listen)
        await writes
        await stream.writeSSE({
          event: 'opening',
          data: JSON.stringify({ opening: await openingView(viewer, opening) }),
        })
      } catch (error) {
        await writes.catch(() => undefined)
        await stream.writeSSE({ event: 'failure', data: JSON.stringify(streamFailure(error)) })
      }
    })
  }

  api.post('/requests', async (c) => {
    const input = requestSchema.parse(await c.req.json())
    const viewer = viewerOf(c)
    if (wantsStream(c)) {
      return draftStream(c, viewer, (listen) => services.openings.requestOpening(viewer, input, listen))
    }
    const opening = await services.openings.requestOpening(viewer, input)
    return c.json({ opening: await openingView(viewer, opening) }, 201)
  })

  api.get('/leaders', async (c) => c.json({ leaders: await services.openings.leaders(viewerOf(c)) }))

  api.put('/openings/:id/manager', async (c) => {
    const { managerId } = managerBody.parse(await c.req.json().catch(() => null))
    const opening = await services.openings.changeManager(viewerOf(c), c.req.param('id'), managerId)
    return c.json(await views.detail(viewerOf(c), opening.id))
  })

  api.get('/openings/:id', async (c) => c.json(await views.detail(viewerOf(c), c.req.param('id'))))

  api.get('/openings/:id/request', async (c) => {
    const viewer = viewerOf(c)
    const opening = await services.context.requireOpening(viewer, c.req.param('id'))
    if (c.req.query('scope') === 'team') await services.context.requireInTeam(viewer, opening)
    return c.json({ opening: await openingView(viewer, opening) })
  })

  api.get('/openings/:id/setup', async (c) => c.json(await setup.view(viewerOf(c), c.req.param('id'))))

  api.post('/openings/:id/setup/stages/:stageId/pass-rule', async (c) => {
    const { rule } = passRuleSchema.parse(await c.req.json())
    return c.json(await setup.setPassRule(viewerOf(c), c.req.param('id'), c.req.param('stageId'), rule))
  })

  api.post('/openings/:id/setup/test', async (c) => {
    const { sample } = setupTestSchema.parse(await c.req.json().catch(() => ({})))
    return c.json(await setup.test(viewerOf(c), c.req.param('id'), sample))
  })

  api.put('/openings/:id/setup/feedback-channel', async (c) => {
    const { channel } = feedbackChannelInputSchema.parse(await c.req.json())
    return c.json(await setup.setFeedbackChannel(viewerOf(c), c.req.param('id'), channel))
  })

  api.put('/openings/:id/setup/questions', async (c) => {
    const { questions } = z.object({ questions: applicationQuestionsSchema }).parse(await c.req.json())
    return c.json(await setup.setQuestions(viewerOf(c), c.req.param('id'), questions))
  })

  api.put('/openings/:id/setup/message-approval', async (c) => {
    const { kind, required } = messageApprovalInputSchema.parse(await c.req.json())
    return c.json(await setup.setMessageApproval(viewerOf(c), c.req.param('id'), kind, required))
  })

  api.put('/openings/:id/setup/writing-assessment', async (c) => {
    const { assessmentId } = z.object({ assessmentId: z.uuid().nullable() }).parse(await c.req.json())
    return c.json(await setup.setWritingAssessment(viewerOf(c), c.req.param('id'), assessmentId))
  })

  api.put('/openings/:id/setup/listing', async (c) => {
    const { listed } = listingInputSchema.parse(await c.req.json())
    return c.json(await setup.setListed(viewerOf(c), c.req.param('id'), listed))
  })

  api.post('/openings/:id/setup/publish', async (c) =>
    c.json(await setup.publish(viewerOf(c), c.req.param('id'))),
  )

  api.get('/assessments', async (c) => c.json(await assessments.list(viewerOf(c))))

  api.get('/guidance', async (c) => c.json(await inclusion.company()))

  api.put('/guidance', async (c) => {
    const { body } = guidanceInputSchema.parse(await c.req.json())
    return c.json(await inclusion.setCompany(viewerOf(c), body))
  })

  api.get('/openings/:id/guidance', async (c) =>
    c.json(await inclusion.ofOpening(viewerOf(c), c.req.param('id'))),
  )

  api.put('/openings/:id/guidance', async (c) => {
    const { body } = guidanceInputSchema.parse(await c.req.json())
    return c.json(await inclusion.setOpening(viewerOf(c), c.req.param('id'), body))
  })

  api.get('/openings/:id/rejections', async (c) =>
    c.json(await inclusion.rejections(viewerOf(c), c.req.param('id'))),
  )

  api.get('/openings/:id/draft', async (c) => {
    const opening = await services.context.requireOpening(viewerOf(c), c.req.param('id'))
    return c.json({ opening: await openingView(viewerOf(c), opening) })
  })

  api.post('/openings/:id/requests', async (c) => {
    const { text } = askSchema.parse(await c.req.json())
    const request = await views.ask(viewerOf(c), c.req.param('id'), text)
    return c.json(request ? { received: true, request } : { received: true }, 202)
  })

  api.post('/openings/:id/requests/:requestId/retry', async (c) => {
    const request = await views.retryRequest(viewerOf(c), c.req.param('id'), c.req.param('requestId'))
    return c.json({ received: true, request }, 202)
  })

  api.post('/decisions/:id', async (c) => {
    const { optionId } = choiceSchema.parse(await c.req.json())
    await views.decide(viewerOf(c), c.req.param('id'), optionId)
    return c.json({ ok: true })
  })

  api.post('/activities/:id/undo', async (c) => {
    const application = await services.funnel.undoAgentRejection(viewerOf(c), c.req.param('id'))
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.post('/openings/:id/answers', async (c) => {
    const { answers } = z
      .object({ answers: z.array(intakeAnswerSchema).min(1).max(10) })
      .parse(await c.req.json())
    const viewer = viewerOf(c)
    const id = c.req.param('id')
    if (wantsStream(c)) {
      return draftStream(c, viewer, (listen) => services.openings.answerIntake(viewer, id, answers, listen))
    }
    const opening = await services.openings.answerIntake(viewer, id, answers)
    return c.json({ opening: await openingView(viewer, opening) })
  })

  api.patch('/openings/:id/draft', async (c) => {
    const changes = openingDraftSchema.partial().parse(await c.req.json())
    const opening = await services.openings.editDraft(viewerOf(c), c.req.param('id'), changes)
    return c.json({ opening: await openingView(viewerOf(c), opening) })
  })

  api.put('/openings/:id/text', async (c) => {
    const text = openingTextSchema.parse(await c.req.json())
    const opening = await services.openings.editText(viewerOf(c), c.req.param('id'), text)
    return c.json({ opening: await openingView(viewerOf(c), opening) })
  })

  api.post('/openings/:id/decision', async (c) => {
    const input = decisionSchema.parse(await c.req.json())
    const opening = await services.openings.decideOpening(viewerOf(c), c.req.param('id'), input)
    return c.json({ opening: await openingView(viewerOf(c), opening) })
  })

  api.post('/openings/:id/close', async (c) => {
    const opening = await services.openings.closeOpening(viewerOf(c), c.req.param('id'))
    return c.json({ opening: await openingView(viewerOf(c), opening) })
  })

  api.post('/openings/:id/trials', async (c) => {
    const input = trialSchema.parse(await c.req.json())
    const opening = await services.openings.addTrial(viewerOf(c), c.req.param('id'), input)
    return c.json({ opening: await openingView(viewerOf(c), opening) }, 201)
  })

  api.delete('/openings/:id/trials/:kind', async (c) => {
    const kind = trialKindSchema.parse(c.req.param('kind'))
    const opening = await services.openings.removeTrial(viewerOf(c), c.req.param('id'), kind)
    return c.json({ opening: await openingView(viewerOf(c), opening) })
  })

  api.post('/openings/:id/lessons', async (c) => {
    const input = teachSchema.parse(await c.req.json())
    await services.openings.teach(viewerOf(c), c.req.param('id'), input.step, input.lesson)
    return c.json({ ok: true }, 201)
  })

  api.get('/openings/:id/applications', async (c) => {
    const opening = await services.context.requireOpening(viewerOf(c), c.req.param('id'))
    const status = c.req.query('status')
    const applications = await store.listApplications({
      openingId: opening.id,
      stage: c.req.query('stage') || undefined,
      status: status ? z.enum(['active', 'rejected', 'hired', 'withdrawn']).parse(status) : undefined,
      feedbackStatus: c.req.query('feedback') === 'pending' ? 'pending' : undefined,
    })
    return c.json({ applications: applications.map(applicationCard) })
  })

  api.get('/openings/:id/sources', async (c) => {
    const viewer = viewerOf(c)
    if (!isPeopleTeam(viewer)) return c.json({ error: 'forbidden' }, 403)
    const opening = await services.context.requireOpening(viewer, c.req.param('id'))
    return c.json(sourcesOf(await store.countApplicationsBySource(opening.id)))
  })

  api.get('/openings/:id/feedback', async (c) =>
    c.json(await services.funnel.waitingFeedback(viewerOf(c), c.req.param('id'))),
  )

  api.post('/applications/:id/feedback/approve', async (c) => {
    const { text } = approvedTextSchema.parse(await c.req.json())
    const application = await services.funnel.approveFeedback(viewerOf(c), c.req.param('id'), text)
    return c.json({ sendsAt: application.feedbackDueAt })
  })

  api.post('/applications/:id/feedback/hold', async (c) => {
    const application = await services.funnel.holdFeedback(viewerOf(c), c.req.param('id'))
    return c.json({ sendsAt: application.feedbackDueAt })
  })

  api.post('/applications/:id/feedback/keep', async (c) => {
    const application = await services.funnel.keepCandidate(viewerOf(c), c.req.param('id'))
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.get('/conversations', async (c) => {
    const viewer = viewerOf(c)
    if (!isPeopleTeam(viewer)) return c.json({ error: 'forbidden' }, 403)
    const rows = await store.conversationRows(viewerReader(viewer, 'conversations_inbox'), {
      bodies: c.req.query('summary') !== '1',
    })
    const [names, admissions] = await Promise.all([
      people(rows.flatMap((row) => [row.takenOverBy, row.last.sentBy])),
      Promise.all(
        rows.map((row) =>
          row.status === 'hired' && admissionOf ? admissionOf(row.applicationId) : Promise.resolve(null),
        ),
      ),
    ])
    return c.json({
      viewerId: viewer.personId,
      conversations: rows.map((row, index) => ({
        applicationId: row.applicationId,
        openingId: row.openingId,
        candidateName: row.candidateName,
        openingTitle: row.openingTitle,
        stage: row.stage,
        status: row.status,
        hold: row.takenOverBy
          ? { by: names.get(row.takenOverBy) ?? { id: row.takenOverBy, name: '' }, at: row.takenOverAt }
          : null,
        last: {
          body: row.last.body,
          direction: row.last.direction,
          channel: row.last.channel,
          by: row.last.sentBy ? (names.get(row.last.sentBy) ?? null) : null,
          at: row.last.at,
        },
        unanswered: row.unanswered,
        replyWaiting: row.replyWaiting,
        waitingSince: row.waitingSince,
        admission: admissions[index] ?? null,
      })),
    })
  })

  api.get('/applications/:id', async (c) => {
    const viewer = viewerOf(c)
    if (c.req.query('scope') === 'team') {
      const { opening } = await services.context.requireApplication(viewer, c.req.param('id'))
      await services.context.requireInTeam(viewer, opening)
    }
    const application = await views.application(viewer, c.req.param('id'))
    const codingTrial = isPeopleTeam(viewer) ? await codingTrialOf(c.req.param('id')) : null
    return c.json({ ...application, codingTrial })
  })

  api.get('/applications/:id/record', async (c) => {
    const { application, opening, candidate } = await services.context.requireApplication(
      viewerOf(c),
      c.req.param('id'),
    )
    const reader = viewerReader(viewerOf(c), 'application_record')
    const [events, messages, interviews, content, email, phone, trials] = await Promise.all([
      store.listEvents(application.id),
      store.listMessages(reader, application.id),
      store.listInterviews(application.id),
      store.readApplicationContent(reader, application.id, [
        'resumeText',
        'assessmentAnswer',
        'linkedinUrl',
        'answers',
        'referredBy',
      ]),
      store.readApplicantContact(reader, application.id, 'email'),
      store.readApplicantContact(reader, application.id, 'phone'),
      store.listTrials(application.id),
    ])
    const names = await people(events.map((e) => e.actorId))
    return c.json({
      application: {
        ...applicationCard({ ...application, candidate }),
        resumeText: content?.resumeText || null,
        linkedinUrl: content?.linkedinUrl ?? null,
        referredBy: content?.referredBy ?? null,
        answers: answersOf(content?.answers ?? null).map((answer) => ({
          question:
            opening.applicationQuestions.find((question) => question.id === answer.questionId)?.text ??
            answer.questionId,
          answer: answer.answer,
        })),
        assessmentAnswer: content?.assessmentAnswer ?? null,
        screening: application.screening,
        feedback: application.feedback,
      },
      candidate: { id: candidate.id, name: candidate.name, email, phone, city: candidate.city },
      opening: { id: opening.id, title: opening.title, slug: opening.slug, stages: opening.stages },
      events: events.map((event) => ({
        ...event,
        actor: event.actorId ? (names.get(event.actorId) ?? null) : null,
        byAgent: event.actorId === null,
      })),
      messages,
      interviews,
      trials,
    })
  })

  api.post('/applications/:id/contact-offer', async (c) => {
    const input = contactDecisionSchema.parse(await c.req.json())
    await services.screening.settleContactOffer(viewerOf(c), c.req.param('id'), input)
    return c.json({ settled: true })
  })

  api.get('/applications/:id/resume', async (c) => {
    const { application } = await services.context.requireApplication(viewerOf(c), c.req.param('id'))
    const reader = viewerReader(viewerOf(c), 'application_resume')
    const content = await store.readApplicationContent(reader, application.id, ['resumeFile'])
    if (!content?.resumeFile) return c.json({ error: 'not_found' }, 404)
    return c.body(Buffer.from(content.resumeFile, 'base64'), 200, {
      'content-type': 'application/pdf',
      'content-disposition': 'inline; filename="curriculo.pdf"',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    })
  })

  api.post('/applications/:id/move', async (c) => {
    const input = moveSchema.parse(await c.req.json())
    const application = await services.funnel.move(viewerOf(c), c.req.param('id'), input.stage, input.note)
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.post('/applications/:id/reject', async (c) => {
    const input = rejectSchema.parse(await c.req.json())
    const application = await services.funnel.reject(viewerOf(c), c.req.param('id'), {
      reason: input.reason,
      feedback: typeof input.feedback === 'string' ? input.feedback : null,
    })
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.post('/applications/:id/restore', async (c) => {
    const input = restoreSchema.parse(await c.req.json())
    const application = await services.funnel.restore(viewerOf(c), c.req.param('id'), {
      toStage: input.stage,
      reason: input.reason,
    })
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.get('/openings/:id/candidate-answers', async (c) =>
    c.json({
      answers: publicAnswers(await services.conversation.candidateAnswers(viewerOf(c), c.req.param('id'))),
    }),
  )

  api.put('/openings/:id/candidate-answers/:answerId', async (c) => {
    const { answer } = teamAnswerSchema.parse(await c.req.json())
    const answers = await services.conversation.changeCandidateAnswer(
      viewerOf(c),
      c.req.param('id'),
      c.req.param('answerId'),
      answer,
    )
    return c.json({ answers: publicAnswers(answers) })
  })

  api.delete('/openings/:id/candidate-answers/:answerId', async (c) =>
    c.json({
      answers: publicAnswers(
        await services.conversation.removeCandidateAnswer(
          viewerOf(c),
          c.req.param('id'),
          c.req.param('answerId'),
        ),
      ),
    }),
  )

  api.post('/applications/:id/team-questions/:questionId/answer', async (c) => {
    const { answer } = teamAnswerSchema.parse(await c.req.json())
    await services.conversation.answerTeamQuestion(
      viewerOf(c),
      c.req.param('id'),
      c.req.param('questionId'),
      answer,
    )
    return c.json({ ok: true })
  })

  api.post('/applications/:id/requests', async (c) => {
    const { text } = askSchema.parse(await c.req.json())
    await services.conversation.contact(
      viewerOf(c),
      c.req.param('id'),
      `A person on the hiring team asked you to do this with the candidate: ${text}`,
    )
    return c.json({ received: true }, 202)
  })

  api.post('/applications/:id/takeover', async (c) => {
    const application = await services.conversation.takeOver(viewerOf(c), c.req.param('id'))
    return c.json({ application: holdView(application) })
  })

  api.post('/applications/:id/handback', async (c) => {
    const application = await services.conversation.handBack(viewerOf(c), c.req.param('id'))
    return c.json({ application: holdView(application) })
  })

  api.post('/applications/:id/messages', async (c) => {
    const { text } = personMessageSchema.parse(await c.req.json())
    const message = await services.conversation.writeAsPerson(viewerOf(c), c.req.param('id'), text)
    return c.json({ message: { id: message.id, channel: message.channel, at: message.sentAt } }, 201)
  })

  api.get('/applications/:id/coding-notice', async (c) =>
    c.json(await services.conversation.codingNotice(viewerOf(c), c.req.param('id'))),
  )

  api.post('/applications/:id/coding-notice', async (c) => {
    const { byEmail } = z
      .object({ byEmail: z.boolean().default(false) })
      .parse(await c.req.json().catch(() => ({})))
    await services.conversation.sendCodingNotice(viewerOf(c), c.req.param('id'), byEmail)
    return c.json({ ok: true }, 201)
  })

  api.get('/applications/:id/call-link', async (c) =>
    c.json(
      await services.conversation.previewCallLink(
        viewerOf(c),
        c.req.param('id'),
        z.iso.date().parse(c.req.query('until')),
      ),
    ),
  )

  api.post('/applications/:id/call-link', async (c) => {
    const { until } = z.object({ until: z.iso.date() }).parse(await c.req.json())
    return c.json(await services.conversation.renewCallLink(viewerOf(c), c.req.param('id'), until), 201)
  })

  api.post('/applications/:id/reply/approve', async (c) => {
    const input = z
      .object({ draftId: z.uuid(), text: approvedTextSchema.shape.text })
      .parse(await c.req.json())
    const message = await services.conversation.approveReply(viewerOf(c), c.req.param('id'), input)
    return c.json({ message: { id: message.id, channel: message.channel, at: message.sentAt } }, 201)
  })

  api.post('/applications/:id/reply/discard', async (c) => {
    const { draftId } = z.object({ draftId: z.uuid() }).parse(await c.req.json())
    await services.conversation.discardReply(viewerOf(c), c.req.param('id'), draftId)
    return c.json({ ok: true })
  })

  api.post('/applications/:id/approve-for-offer', async (c) => {
    const application = await services.funnel.approveForOffer(viewerOf(c), c.req.param('id'))
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.post('/applications/:id/hire', async (c) => {
    const application = await services.funnel.hire(viewerOf(c), c.req.param('id'))
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.post('/applications/:id/contact', async (c) => {
    const input = contactSchema.parse(await c.req.json().catch(() => ({})))
    const application = await services.conversation.contact(viewerOf(c), c.req.param('id'), input.purpose)
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.post('/applications/:id/messages/inbound', async (c) => {
    if (!isPeopleTeam(viewerOf(c))) return c.json({ error: 'forbidden' }, 403)
    await services.context.requireApplication(viewerOf(c), c.req.param('id'))
    const input = inboundSchema.parse(await c.req.json())
    const application = await services.conversation.receiveMessage(c.req.param('id'), input)
    return c.json({
      application: { id: application.id, stage: application.stage, status: application.status },
    })
  })

  api.get('/applications/:id/slots', async (c) => {
    return c.json(await services.conversation.slots(viewerOf(c), c.req.param('id')))
  })

  api.post('/applications/:id/interviews', async (c) => {
    const input = scheduleSchema.parse(await c.req.json().catch(() => ({})))
    const interview = await services.conversation.schedule(viewerOf(c), c.req.param('id'), input)
    return c.json({ interview }, 201)
  })

  api.post('/description-base', async (c) => {
    if (!isPeopleTeam(viewerOf(c))) return c.json({ error: 'forbidden' }, 403)
    const { items } = pastDescriptionsSchema.parse(await c.req.json())
    return c.json({ added: await store.addPastDescriptions(items) }, 201)
  })

  return api
}

export const APPLICATION_BODY_BYTES = RESUME_FILE_BYTES * 2

export function createPublicRecruitingApi({
  services,
  store,
  onApplied,
}: {
  services: RecruitingServices
  store: RecruitingStore
  onApplied?: (applicationId: string) => void
}): Hono {
  const api = new Hono()
  const smallBody = bodyLimit({ maxSize: 64 * 1024 })
  const applicationBody = bodyLimit({
    maxSize: APPLICATION_BODY_BYTES,
    onError: (c) => c.json({ error: 'too_large' }, 413),
  })
  api.use('*', (c, next) =>
    c.req.method === 'POST' && c.req.path.endsWith('/applications')
      ? applicationBody(c, next)
      : smallBody(c, next),
  )
  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })

  api.get('/openings/:slug/assessment', async (c) => {
    const opening = await store.getOpeningBySlug(c.req.param('slug'))
    if (opening?.status !== 'open' || !opening.draft) return c.json({ error: 'not_found' }, 404)
    const { assessment } = opening.draft
    return c.json({
      title: opening.draft.title,
      case: assessment.case,
      maxChars: assessment.maxChars,
      timeLimitMinutes: assessment.timeLimitMinutes,
      questions: opening.applicationQuestions,
    })
  })

  api.post('/openings/:slug/applications', async (c) => {
    const input = applicationInputSchema.parse(await c.req.json())
    try {
      const application = await services.screening.apply(c.req.param('slug'), input)
      onApplied?.(application.id)
    } catch (error) {
      if (!(error instanceof RecruitingError && error.code === 'duplicate')) throw error
    }
    return c.json({ received: true }, 202)
  })

  return api
}

export function createRecruitingHooks({
  services,
  whatsapp,
}: {
  services: RecruitingServices
  whatsapp?: WhatsAppConfig
}): Hono {
  const api = new Hono()
  api.use('/whatsapp', bodyLimit({ maxSize: 256 * 1024 }))
  if (!whatsapp) return api
  api.get('/whatsapp', (c) => {
    const token = c.req.query('hub.verify_token')
    const challenge = c.req.query('hub.challenge')
    if (c.req.query('hub.mode') !== 'subscribe' || token !== whatsapp.verifyToken || !challenge) {
      return c.json({ error: 'forbidden' }, 403)
    }
    return c.text(challenge)
  })

  api.post('/whatsapp', async (c) => {
    const raw = await c.req.text()
    if (!signatureIsValid(raw, c.req.header('x-hub-signature-256'), whatsapp.appSecret)) {
      return c.json({ error: 'forbidden' }, 403)
    }
    const messages = inboundMessages(JSON.parse(raw), whatsapp.phoneNumberId)
    for (const message of messages) {
      await services.conversation
        .receiveFromCandidate({
          channel: 'whatsapp',
          from: message.from,
          body: message.text,
          externalId: message.id,
        })
        .catch((error: unknown) => {
          console.error(
            'recruiting whatsapp inbound failed',
            message.id,
            error instanceof Error ? error.message : error,
          )
        })
    }
    return c.json({ received: messages.length })
  })
  return api
}
