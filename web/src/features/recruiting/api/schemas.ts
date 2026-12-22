import { z } from 'zod'

const count = z.number().int().nonnegative()
const score = z.number().min(0).max(10)
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const personRefSchema = z.object({ id: z.uuid(), name: z.string().min(1) })
export type PersonRef = z.infer<typeof personRefSchema>

export const candidateRefSchema = z.object({ applicationId: z.uuid(), name: z.string().min(1) })
export type CandidateRef = z.infer<typeof candidateRefSchema>

export const paySchema = z.object({
  currency: z.literal('BRL'),
  min: z.number().int().positive(),
  max: z.number().int().positive().nullable(),
  commission: z.boolean(),
})
export type Pay = z.infer<typeof paySchema>

export const openingStatuses = ['open', 'draft', 'closed'] as const
export const openingStatusSchema = z.enum(openingStatuses)
export type OpeningStatus = z.infer<typeof openingStatusSchema>

export const agentActions = ['source', 'screen', 'grade', 'message', 'call', 'schedule'] as const
export const stageActorSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('agent'), action: z.enum(agentActions) }),
  z.object({ type: z.literal('person'), person: personRefSchema }),
])
export type StageActor = z.infer<typeof stageActorSchema>

export const verdictSuggestions = ['advance', 'reject', 'unsure'] as const
export const verdictSuggestionSchema = z.enum(verdictSuggestions)
export type VerdictSuggestion = z.infer<typeof verdictSuggestionSchema>

export const verdictRowSchema = z.object({
  id: z.uuid(),
  applicationId: z.uuid(),
  name: z.string().min(1),
  stage: z.string().min(1),
  next: z.string().min(1),
  nextLeader: z.string().min(1).nullable(),
  suggestion: verdictSuggestionSchema,
  reason: z.string(),
  at: z.iso.datetime(),
  startsAt: z.iso.datetime().nullable(),
  durationSeconds: count.nullable(),
  met: count.nullable(),
  total: count.nullable(),
  insider: z.boolean().default(false),
})
export type VerdictRow = z.infer<typeof verdictRowSchema>

export const openingRowSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  team: z.string().min(1),
  headcount: z.number().int().positive(),
  badge: z.string().min(1).nullable(),
  manager: personRefSchema,
  peoplePartner: personRefSchema.nullable(),
  sourcing: z.enum(['inbound', 'outbound']),
  funnel: z.array(z.object({ stageId: z.string().min(1), name: z.string().min(1), count })).min(1),
  goal: z.object({ target: count, reached: count, stageName: z.string().min(1) }),
  dueDate: calendarDate.nullable(),
  now: z
    .object({
      kind: z.enum(['waiting_on_you', 'agent']),
      summary: z.string().min(1),
      applicationId: z.string().optional(),
    })
    .nullable(),
  verdicts: z.array(verdictRowSchema).default([]),
})
export type OpeningRow = z.infer<typeof openingRowSchema>

export const openingsListSchema = z.object({
  counts: z.object({ open: count, draft: count, closed: count }),
  metrics: z.object({
    averageDaysToOffer: z.number().nonnegative().nullable(),
    applicationsThisMonth: count,
    onTime: count,
  }),
  openings: z.array(openingRowSchema),
})
export type OpeningsList = z.infer<typeof openingsListSchema>

export const openingRequestMinLength = 3
export const openingRequestMaxLength = 4000
export const requestedOpeningStatuses = [
  'intake',
  'awaiting_approval',
  'changes_requested',
  'open',
  'closed',
] as const
export const intakeQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  options: z.array(z.string().min(1)),
  field: z.string().min(1).nullish(),
  suggestion: z.object({ option: z.number().int().min(0), reason: z.string().min(1) }).nullish(),
})
export type IntakeQuestion = z.infer<typeof intakeQuestionSchema>

export const workplaceModes = ['remote', 'hybrid', 'onsite'] as const
export const contractTypes = ['clt', 'pj', 'internship', 'temporary'] as const

export const openingDraftSchema = z.object({
  title: z.string().min(1),
  teamName: z.string().min(1).nullable(),
  headcount: z.number().int().positive(),
  workplace: z.object({
    mode: z.enum(workplaceModes),
    city: z.string().min(1).nullable(),
    onsiteDays: z.number().int().min(0).max(5).nullable(),
  }),
  contract: z.enum(contractTypes).nullable(),
  pay: paySchema.nullable(),
  summary: z.string().min(1),
})
export type OpeningDraft = z.infer<typeof openingDraftSchema>

export const requestedOpeningSchema = z.object({
  opening: z.object({
    id: z.uuid(),
    title: z.string().min(1),
    status: z.enum(requestedOpeningStatuses),
    teamName: z.string().nullable().default(null),
    headcount: z.number().int().positive().default(1),
    hiringManager: z.object({ id: z.string(), name: z.string() }).nullable().default(null),
    requestedBy: z.object({ id: z.string(), name: z.string() }).nullable().default(null),
    questions: z.array(intakeQuestionSchema),
    answers: z.array(z.object({ questionId: z.string().min(1), answer: z.string().min(1) })).default([]),
    draft: openingDraftSchema.nullable().default(null),
    stages: z
      .array(z.object({ key: z.string().min(1), name: z.string().min(1), owner: z.string().min(1) }))
      .default([]),
  }),
})
export type RequestedOpening = z.infer<typeof requestedOpeningSchema>['opening']

export const openingTextSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  responsibilities: z.array(z.string().min(1)),
  requirements: z.array(z.string().min(1)),
})
export type OpeningText = z.infer<typeof openingTextSchema>

export const openingTextDetailSchema = z.object({
  opening: z.object({
    id: z.uuid(),
    title: z.string().min(1),
    status: z.enum(requestedOpeningStatuses),
    slug: z.string().min(1).nullable(),
    draft: openingTextSchema
      .extend(openingDraftSchema.pick({ teamName: true, workplace: true, contract: true, pay: true }).shape)
      .nullable(),
  }),
})
export type OpeningTextDetail = z.infer<typeof openingTextDetailSchema>['opening']

export const openingSourcesSchema = z.object({
  total: z.number().int().nonnegative(),
  sources: z.array(z.object({ source: z.string().min(1), count: z.number().int().positive() })),
})
export type OpeningSources = z.infer<typeof openingSourcesSchema>

export const decisionSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  detail: z.string().min(1).nullable(),
  people: z.array(z.object({ name: z.string().min(1) })),
  options: z
    .array(z.object({ id: z.string().min(1), label: z.string().min(1), primary: z.boolean() }))
    .min(1),
  preview: z
    .object({
      to: z.string().min(1),
      body: z.string().min(1),
      more: z.number().int().nonnegative(),
      channel: z.enum(['email', 'whatsapp_and_email', 'whatsapp_or_email']).default('email'),
      kind: z.enum(['feedback', 'outreach']).default('feedback'),
    })
    .nullable()
    .default(null),
  brief: openingDraftSchema
    .pick({ summary: true, workplace: true, contract: true })
    .extend({ listed: z.boolean().default(true) })
    .nullable()
    .default(null),
})
export type Decision = z.infer<typeof decisionSchema>

export const activityKinds = ['call', 'schedule', 'filter', 'search', 'message', 'grade', 'other'] as const
export const activitySchema = z.object({
  id: z.uuid(),
  kind: z.enum(activityKinds),
  summary: z.string().min(1),
  at: z.iso.datetime(),
  undoable: z.boolean(),
  applicationId: z.uuid().nullable().default(null),
  clipped: z.boolean().default(false),
})
export type Activity = z.infer<typeof activitySchema>

export const openingRequestStatuses = ['working', 'answered', 'failed'] as const
export const openingRequestSchema = z.object({
  id: z.uuid(),
  text: z.string().min(1),
  author: personRefSchema.nullable(),
  at: z.iso.datetime(),
  status: z.enum(openingRequestStatuses),
  answer: z.string().min(1).nullable(),
  answeredAt: z.iso.datetime().nullable(),
})
export type OpeningRequest = z.infer<typeof openingRequestSchema>
export const askedSchema = z.object({ request: openingRequestSchema.optional() })

export const openingStageSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  count,
  actor: stageActorSchema,
  now: z.object({
    highlight: z.string().min(1).nullable(),
    detail: z.string().min(1).nullable(),
    active: count.default(0),
  }),
  passRule: z.string().min(1),
})
export type OpeningStage = z.infer<typeof openingStageSchema>

export const openingDetailSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  team: z.string().min(1),
  status: openingStatusSchema,
  manager: personRefSchema,
  pay: paySchema.nullable(),
  openedAt: z.iso.datetime(),
  publicSlug: z.string().min(1).nullable(),
  openedBy: personRefSchema.nullable().optional(),
  goal: z.object({
    target: count,
    reached: count,
    stageName: z.string().min(1),
    dueDate: calendarDate.nullable(),
    owner: personRefSchema,
    candidates: z.array(candidateRefSchema),
  }),
  stages: z.array(openingStageSchema).min(1),
  exits: z.object({ total: count, withFeedback: count, feedbackWaiting: count }),
  decisions: z.array(decisionSchema),
  activity: z.array(activitySchema),
  requests: z.array(openingRequestSchema).default([]),
})
export type OpeningDetail = z.infer<typeof openingDetailSchema>

export const resourceKinds = ['profile', 'assessment', 'chat', 'call', 'note'] as const
export const approvalKinds = [
  'reject_with_feedback',
  'internal_candidate',
  'pay_outside_range',
  'offer',
  'other',
] as const

export const feedbackChannels = ['email', 'whatsapp_and_email', 'whatsapp_or_email'] as const
export type FeedbackChannel = (typeof feedbackChannels)[number]

export const heardFromKeys = [
  'linkedin',
  'referral',
  'instagram',
  'company_site',
  'job_board',
  'other',
] as const

export const applicationQuestionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  options: z.array(z.string().min(1)).default([]),
  required: z.boolean().default(false),
})
export type ApplicationQuestion = z.infer<typeof applicationQuestionSchema>

export const messageKinds = ['outreach', 'conversation', 'feedback'] as const
export type MessageKind = (typeof messageKinds)[number]
export const messageApprovalSchema = z.object({
  outreach: z.boolean(),
  conversation: z.boolean(),
  feedback: z.boolean(),
})
export type MessageApproval = z.infer<typeof messageApprovalSchema>
export const messageApprovalSavedSchema = z.object({ approval: messageApprovalSchema })
const standardMessageApproval: MessageApproval = { outreach: true, conversation: true, feedback: true }

export const heldFeedbackSchema = z.object({ sendsAt: z.string().nullable() })

export const waitingFeedbackSchema = z.object({
  approval: z.boolean(),
  channel: z.enum(feedbackChannels),
  openingTitle: z.string().min(1),
  subject: z.string().min(1),
  items: z.array(
    z.object({
      id: z.uuid(),
      candidateName: z.string().min(1),
      stage: z.string().nullable(),
      score: z.number().nullable(),
      reason: z.string().nullable(),
      byAgent: z.boolean(),
      text: z.string().min(1),
      rejectedAt: z.string().nullable(),
      sendsAt: z.string().nullable(),
      approved: z.boolean(),
      failed: z.boolean(),
    }),
  ),
})
export type WaitingFeedback = z.infer<typeof waitingFeedbackSchema>
export type WaitingFeedbackItem = WaitingFeedback['items'][number]

export const openingSetupSchema = z.object({
  openingId: z.uuid(),
  title: z.string().min(1),
  template: z.string().min(1).nullable(),
  draftChanges: count.nullable(),
  feedbackChannel: z.enum(feedbackChannels),
  listed: z.boolean().default(true),
  messageApproval: z
    .object({ now: messageApprovalSchema, standard: messageApprovalSchema })
    .default({ now: standardMessageApproval, standard: standardMessageApproval }),
  questions: z.array(applicationQuestionSchema).default([]),
  writingAssessmentId: z.uuid().nullable().default(null),
  stages: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        detail: z.string().min(1).nullable(),
        actor: stageActorSchema,
        uses: z.array(z.object({ kind: z.enum(resourceKinds), label: z.string().min(1) })),
        passRule: z.object({ current: z.string().min(1), options: z.array(z.string().min(1)).min(1) }),
      }),
    )
    .min(1),
  approvals: z.array(
    z.object({ id: z.string().min(1), kind: z.enum(approvalKinds), label: z.string().min(1) }),
  ),
  profile: z.object({
    skills: z.array(z.string().min(1)),
    pay: paySchema.nullable(),
    workplace: z.object({
      mode: z.enum(['remote', 'hybrid', 'onsite']),
      city: z.string().min(1).nullable(),
      days: z.string().min(1).nullable(),
    }),
  }),
  test: z
    .object({
      done: count,
      total: count,
      results: z.array(z.object({ label: z.string().min(1), before: z.string(), after: z.string() })),
      flipped: count,
    })
    .nullable(),
  changes: z.array(z.object({ label: z.string().min(1), before: z.string().nullable(), after: z.string() })),
})
export type OpeningSetup = z.infer<typeof openingSetupSchema>

export const trialKinds = ['sales_call', 'coding'] as const
export type TrialKind = (typeof trialKinds)[number]
export type NewTrial = { kind: TrialKind; after: string; minScore: number }

export function trialOfStage(stageId: string): TrialKind | null {
  return trialKinds.find((kind) => kind === stageId) ?? null
}

export const stepStatuses = ['done', 'current', 'pending', 'failed'] as const

export const interviewRecordingStatuses = [
  'off',
  'scheduled',
  'waiting',
  'recording',
  'saving',
  'done',
  'failed',
] as const

const interviewSchema = z.object({
  id: z.uuid(),
  stage: z.string().min(1),
  startsAt: z.iso.datetime(),
  interviewers: z.array(z.string().min(1)),
  recording: z.enum(interviewRecordingStatuses),
  failure: z.string().min(1).nullable(),
  durationSeconds: count.nullable(),
  summary: z.string().min(1).nullable(),
  signals: z.array(
    z.object({
      kind: z.enum(['strength', 'concern', 'to_check']),
      text: z.string().min(1),
      atSeconds: count.nullable(),
    }),
  ),
  criteria: z.array(
    z.object({
      criterion: z.string().min(1),
      evidence: z.enum(['shown', 'not_shown', 'unclear']),
      note: z.string().min(1),
      atSeconds: count.nullable(),
    }),
  ),
  verdict: z.object({ suggestion: verdictSuggestionSchema, reason: z.string() }).nullable().default(null),
  transcript: z.boolean(),
  video: z.boolean(),
})
export type Interview = z.infer<typeof interviewSchema>

export const timelineKinds = [
  'applied',
  'screening',
  'assessment',
  'trial',
  'messages',
  'interview',
  'moved',
  'rejected',
  'hired',
] as const
export const timelineTabs = ['form', 'screening', 'assessment', 'trial', 'messages', 'interview'] as const
export const timelineItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(timelineKinds),
  at: z.iso.datetime(),
  stage: z.string().min(1).nullable(),
  passed: z.boolean().nullable(),
  score: z.number().nullable(),
  met: count.nullable(),
  total: count.nullable(),
  count: count.nullable(),
  channel: z.enum(['whatsapp', 'email']).nullable(),
  durationSeconds: count.nullable(),
  people: z.array(z.string().min(1)),
  target: z.object({ tab: z.enum(timelineTabs), id: z.string().min(1).nullable() }).nullable(),
})
export type TimelineItem = z.infer<typeof timelineItemSchema>

export const stageDecisionSchema = z.object({
  id: z.uuid(),
  stage: z.string().min(1),
  next: z.string().min(1),
  nextLeader: z.string().min(1).nullable(),
  suggestion: verdictSuggestionSchema,
  reason: z.string(),
  at: z.iso.datetime(),
  insider: z.boolean().default(false),
})
export type StageDecision = z.infer<typeof stageDecisionSchema>

export const interviewTranscriptSchema = z.object({
  lines: z.array(z.object({ speaker: z.string().min(1), text: z.string().min(1), atSeconds: count })),
})
export type TranscriptLine = z.infer<typeof interviewTranscriptSchema>['lines'][number]
export const codingTrialStatuses = ['invited', 'done', 'failed', 'expired'] as const
export const maxPlannedChallenges = 10
export const planMinutes = { min: 10, max: 600 } as const
export const codingModels = [
  'anthropic/claude-sonnet-5.5',
  'anthropic/claude-opus-5.5',
  'anthropic/claude-haiku-5.5',
] as const
export type CodingModel = (typeof codingModels)[number]
export const codingFormats = ['live', 'home'] as const
export const planBudget = { min: 0.5, max: 100 } as const
export const codingPlanSchema = z.object({
  challengeIds: z.array(z.uuid()).min(1).max(maxPlannedChallenges),
  minutes: z.number().int().min(planMinutes.min).max(planMinutes.max),
  locale: z.enum(['pt', 'en']).default('pt'),
  scheduledAt: z.iso.datetime().nullable().default(null),
  format: z.enum(codingFormats).default('home'),
  model: z.enum(codingModels).nullable().default(null),
  budgetUsd: z.number().min(planBudget.min).max(planBudget.max).nullable().default(null),
})
export type CodingPlan = z.infer<typeof codingPlanSchema>
export const codingPlanResultSchema = z.object({ plan: codingPlanSchema })
export const maxScheduleDays = 120
export const recentPlanSchema = codingPlanSchema
  .omit({ scheduledAt: true })
  .extend({ trialId: z.uuid(), openingTitle: z.string().min(1) })
export type RecentPlan = z.infer<typeof recentPlanSchema>
export const recentPlansSchema = z.object({ plans: z.array(recentPlanSchema) })
export const codingNoticeSchema = z.object({
  text: z.string().min(1),
  locale: z.enum(['pt', 'en']),
  whatsappClosed: z.boolean().default(false),
  hasEmail: z.boolean().default(true),
})
export const codingNoticeSentSchema = z.object({ ok: z.literal(true) })
export type CodingNotice = z.infer<typeof codingNoticeSchema>
export const maxInvites = 30
export const codingInvitableSchema = z.object({
  applicationId: z.uuid(),
  candidateName: z.string().min(1),
  openingTitle: z.string().min(1),
  stageName: z.string(),
  waiting: z.boolean(),
  whatsappClosed: z.boolean().default(false),
  hasEmail: z.boolean().default(true),
})
export type CodingInvitable = z.infer<typeof codingInvitableSchema>
export const codingInvitablesSchema = z.object({ people: z.array(codingInvitableSchema) })
export const codingInviteOutcomes = [
  'sent',
  'waiting_reply',
  'held',
  'started',
  'closed',
  'not_told',
  'failed',
] as const
export type CodingInviteOutcome = (typeof codingInviteOutcomes)[number]
export const codingInviteResultsSchema = z.object({
  results: z.array(z.object({ applicationId: z.uuid(), outcome: z.enum(codingInviteOutcomes) })),
})
export type CodingInviteResult = z.infer<typeof codingInviteResultsSchema>['results'][number]
export const codingTrialSchema = z.object({
  id: z.uuid(),
  status: z.enum(codingTrialStatuses),
  started: z.boolean().default(false),
  plan: codingPlanSchema.nullable().default(null),
})
export type CodingTrial = z.infer<typeof codingTrialSchema>
export const applicationSchema = z.object({
  id: z.uuid(),
  opening: z.object({ id: z.uuid(), title: z.string().min(1), leader: personRefSchema.optional() }),
  candidate: z.object({
    name: z.string().min(1),
    headline: z.string().min(1).nullable(),
    city: z.string().min(1).nullable(),
  }),
  form: z
    .object({
      linkedinUrl: z.string().min(1).nullable(),
      resumeUrl: z.string().min(1).nullable(),
      heardFrom: z.enum(heardFromKeys).nullable().default(null),
      referredBy: z.string().min(1).nullable().default(null),
      answers: z.array(z.object({ question: z.string().min(1), answer: z.string().min(1) })),
    })
    .default({ linkedinUrl: null, resumeUrl: null, heardFrom: null, referredBy: null, answers: [] }),
  steps: z
    .array(
      z.object({
        stageId: z.string().min(1),
        name: z.string().min(1),
        status: z.enum(stepStatuses),
        result: z.string().min(1).nullable(),
        detail: z.string().min(1).nullable(),
      }),
    )
    .min(1),
  brief: z
    .object({
      context: z.string().min(1),
      headline: z.string().min(1),
      facts: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })),
      questions: z.array(z.object({ text: z.string().min(1), why: z.string().min(1).nullable() })),
      interview: z
        .object({ stage: z.string().min(1), summary: z.string().min(1) })
        .nullable()
        .optional(),
    })
    .nullable(),
  evidence: z.object({
    calls: z.array(
      z.object({
        id: z.uuid(),
        scenario: z.string().min(1),
        score: score.nullable(),
        durationSeconds: count,
        recordingUrl: z.url().nullable(),
        checks: z.array(z.object({ text: z.string().min(1), passed: z.boolean() })),
        criteria: z.array(z.object({ label: z.string().min(1), score })),
      }),
    ),
    coding: z
      .array(
        z.object({
          id: z.uuid(),
          name: z.string().min(1),
          score: score.nullable(),
          durationSeconds: count,
          checks: z.array(z.object({ text: z.string().min(1), passed: z.boolean() })),
          criteria: z.array(z.object({ label: z.string().min(1), score })),
        }),
      )
      .optional(),
    assessment: z
      .object({
        name: z.string().min(1),
        score: score.nullable(),
        durationMinutes: count.nullable(),
        answer: z.string(),
        conversation: z.array(z.object({ role: z.enum(['candidate', 'ai']), text: z.string().min(1) })),
      })
      .nullable(),
    messages: z.array(
      z.object({
        id: z.uuid(),
        channel: z.enum(['whatsapp', 'email']),
        from: z.enum(['candidate', 'agent', 'person']),
        onBehalfOf: z.string().min(1).nullable(),
        text: z.string().min(1),
        at: z.iso.datetime(),
      }),
    ),
    groupSession: z
      .object({
        by: personRefSchema,
        outcome: z.enum(['approved', 'rejected', 'pending']),
        notes: z.string().min(1).nullable(),
      })
      .nullable(),
    interviews: z.array(interviewSchema).optional(),
  }),
  allowedActions: z.array(z.enum(['approve_for_offer', 'reject_with_feedback'])),
  codingTrial: codingTrialSchema.nullable().default(null),
  closure: z
    .object({
      status: z.enum(['rejected', 'hired', 'withdrawn']),
      stage: z.string().min(1).nullable(),
      at: z.iso.datetime(),
      cause: z.enum(['profile', 'score', 'stated']),
      score: z.number().nullable(),
      minScore: z.number().nullable(),
      reason: z.string().min(1).nullable(),
      byAgent: z.boolean(),
      feedback: z.enum(['pending', 'sent']).nullable(),
      feedbackAt: z.iso.datetime().nullable(),
      undoId: z.uuid().nullable(),
      aiWritesOnReopen: z.boolean().default(false),
    })
    .nullable()
    .default(null),
  waitingReply: z
    .object({
      id: z.uuid(),
      body: z.string().min(1),
      channel: z.enum(['whatsapp', 'email']),
      windowClosed: z.boolean(),
      at: z.string(),
    })
    .nullable()
    .default(null),
  contactOffer: z
    .object({
      at: z.iso.datetime(),
      name: z.object({ current: z.string(), offered: z.string() }).nullable(),
      phone: z.object({ current: z.string().nullable(), offered: z.string() }).nullable(),
    })
    .nullable()
    .default(null),
  teamQuestions: z
    .array(
      z.object({
        id: z.uuid(),
        question: z.string().min(1),
        at: z.iso.datetime(),
        answer: z.string().min(1).nullable(),
        draft: z
          .object({
            answer: z.string().min(1),
            gap: z.string().min(1).nullable().default(null),
            sources: z
              .array(z.object({ policyId: z.string(), title: z.string(), section: z.string() }))
              .min(1),
          })
          .nullable()
          .catch(null),
      }),
    )
    .default([]),
  timeline: z.array(timelineItemSchema).default([]),
  stageDecision: stageDecisionSchema.nullable().default(null),
})
export type Application = z.infer<typeof applicationSchema>
export type ContactDecision = { decision: 'accept' | 'refuse'; name: string | null; phone: string | null }

export const stageOwners = ['agent', 'people_team', 'leader'] as const
export const leaderActivityKinds = ['interview_verdict', 'moved', 'hired', 'screened', 'requested'] as const
const leaderActivitySchema = z.object({
  id: z.string().min(1),
  kind: z.enum(leaderActivityKinds),
  at: z.iso.datetime(),
  openingTitle: z.string().min(1),
  name: z.string().min(1).nullable(),
  stage: z.string().min(1).nullable(),
  count: count.nullable(),
})
export type LeaderActivity = z.infer<typeof leaderActivitySchema>

export const leaderReadingSchema = z.object({
  openingId: z.uuid(),
  openingTitle: z.string().min(1),
  applicationId: z.uuid(),
  name: z.string().min(1),
  stage: z.string().min(1),
  next: z.string().min(1),
  nextIsYou: z.boolean(),
  decider: z.enum(['leader', 'people_team']),
  suggestion: verdictSuggestionSchema,
  reason: z.string(),
  at: z.iso.datetime(),
  startsAt: z.iso.datetime(),
  durationSeconds: count.nullable(),
  summary: z.string().min(1).nullable(),
  met: count.nullable(),
  total: count.nullable(),
})
export type LeaderReading = z.infer<typeof leaderReadingSchema>

export const openingGroups = ['open', 'with_people_team', 'closed'] as const
export const leaderOpeningRowSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  team: z.string().min(1).nullable(),
  group: z.enum(openingGroups),
  status: z.enum(['intake', 'awaiting_approval', 'changes_requested', 'open', 'closed']),
  createdAt: z.string().min(1),
  openedAt: z.string().min(1).nullable(),
  closedAt: z.string().min(1).nullable(),
  applications: count,
  hired: count,
  stages: z.array(
    z.object({ key: z.string().min(1), name: z.string().min(1), owner: z.enum(stageOwners), active: count }),
  ),
  newReadings: count,
})
export type LeaderOpeningRow = z.infer<typeof leaderOpeningRowSchema>

export const leaderOpeningsSchema = z.object({
  openings: z.array(leaderOpeningRowSchema),
  newReadings: count,
  latest: leaderReadingSchema.nullable(),
  activity: z.array(leaderActivitySchema),
})
export type LeaderOpenings = z.infer<typeof leaderOpeningsSchema>

export const leaderOpeningSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  team: z.string().min(1).nullable(),
  group: z.enum(openingGroups),
  status: z.enum(['intake', 'awaiting_approval', 'changes_requested', 'open', 'closed']),
  openedAt: z.string().min(1).nullable(),
  createdAt: z.string().min(1),
  headcount: z.number().int().positive(),
  requestedBy: z.object({ id: z.uuid(), name: z.string().min(1).nullable() }),
  peoplePartner: z.object({ id: z.uuid(), name: z.string().min(1).nullable() }).nullable(),
  workplace: z
    .object({ mode: z.enum(['onsite', 'hybrid', 'remote']), city: z.string().min(1).nullable() })
    .nullable(),
  stages: z.array(
    z.object({ key: z.string().min(1), name: z.string().min(1), owner: z.enum(stageOwners), count }),
  ),
  newReadings: z.array(leaderReadingSchema),
  withYou: z.array(
    z.object({
      applicationId: z.uuid(),
      name: z.string().min(1),
      interviewAt: z.iso.datetime().nullable(),
      enteredAt: z.iso.datetime().nullable(),
      previous: z.object({ stage: z.string().min(1), met: count, total: count }).nullable(),
    }),
  ),
  withPeopleTeam: z.object({
    stage: z.string().min(1).nullable(),
    people: z.array(
      z.object({
        applicationId: z.uuid(),
        name: z.string().min(1),
        stage: z.string().min(1),
        interviewAt: z.iso.datetime().nullable(),
      }),
    ),
  }),
  activity: z.array(leaderActivitySchema),
})
export type LeaderOpening = z.infer<typeof leaderOpeningSchema>

const holdSchema = z.object({
  id: z.uuid(),
  takenOverBy: z.uuid().nullable(),
  takenOverAt: z.iso.datetime().nullable(),
})
export type ConversationHold = z.infer<typeof holdSchema>
export const conversationHoldSchema = z.object({ application: holdSchema })
export const applicationCardsSchema = z.object({ applications: z.array(holdSchema) })

export const assessmentKinds = [
  'ai_writing',
  'library_writing',
  'simulated_call',
  'ai_instructions',
  'code',
  'data',
] as const
export const assessmentRowSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  kind: z.enum(assessmentKinds),
  size: z.object({ unit: z.enum(['minutes', 'calls', 'tests']), value: z.number().int().positive() }),
  openings: z.array(z.string().min(1)),
  takenLast30Days: count,
  averageScore: score.nullable(),
  aiCostCents: count.nullable(),
  check: z.enum(['passed', 'reference_failed', 'weak_passed']).nullable(),
})
export type AssessmentRow = z.infer<typeof assessmentRowSchema>
export const assessmentsListSchema = z.object({ assessments: z.array(assessmentRowSchema) })

export const writingAssessmentLimits = {
  title: 120,
  case: 4000,
  criterion: 300,
  criteria: 12,
  minutes: { min: 5, max: 120 },
  chars: { min: 100, max: 5000 },
} as const
export const writingAssessmentInputSchema = z.object({
  title: z.string().trim().min(1).max(writingAssessmentLimits.title),
  case: z.string().trim().min(1).max(writingAssessmentLimits.case),
  rubric: z
    .array(z.string().trim().min(1).max(writingAssessmentLimits.criterion))
    .min(1)
    .max(writingAssessmentLimits.criteria),
  timeLimitMinutes: z
    .number()
    .int()
    .min(writingAssessmentLimits.minutes.min)
    .max(writingAssessmentLimits.minutes.max),
  maxChars: z.number().int().min(writingAssessmentLimits.chars.min).max(writingAssessmentLimits.chars.max),
})
export type WritingAssessmentInput = z.infer<typeof writingAssessmentInputSchema>
export const writingAssessmentSchema = writingAssessmentInputSchema.extend({
  id: z.uuid(),
  status: z.enum(['active', 'archived']),
  check: z.enum(['pending', 'passed', 'reference_failed', 'weak_passed']),
  openings: z.array(z.object({ id: z.uuid(), title: z.string().min(1) })),
  updatedAt: z.iso.datetime(),
})
export type WritingAssessment = z.infer<typeof writingAssessmentSchema>
export const writingAssessmentsListSchema = z.object({ assessments: z.array(writingAssessmentSchema) })

export const guidanceMaxLength = 4000
export const guidanceEntrySchema = z
  .object({
    body: z.string().min(1).max(guidanceMaxLength),
    updatedBy: personRefSchema.nullable(),
    updatedAt: z.iso.datetime(),
  })
  .nullable()
export type GuidanceEntry = z.infer<typeof guidanceEntrySchema>
export const companyGuidanceSchema = z.object({ company: guidanceEntrySchema })

export const approvalDeliveryModes = ['direct', 'channel', 'both'] as const
export type ApprovalDeliveryMode = (typeof approvalDeliveryModes)[number]

export const slackChannelSchema = z.object({ id: z.string(), name: z.string() })
export type SlackChannelChoice = z.infer<typeof slackChannelSchema>

export const approvalDeliverySchema = z.object({
  mode: z.enum(approvalDeliveryModes),
  channel: slackChannelSchema.nullable(),
})
export type ApprovalDelivery = z.infer<typeof approvalDeliverySchema>

export const approvalDeliveryViewSchema = z.object({
  delivery: approvalDeliverySchema,
  slack: z.boolean(),
  channels: z.array(slackChannelSchema).nullable(),
})
export type ApprovalDeliveryView = z.infer<typeof approvalDeliveryViewSchema>

export const approvalDeliverySavedSchema = z.object({ delivery: approvalDeliverySchema })
export type CompanyGuidance = z.infer<typeof companyGuidanceSchema>
export const openingGuidanceSchema = z.object({ company: guidanceEntrySchema, opening: guidanceEntrySchema })

export const candidateAnswersSchema = z.object({
  answers: z.array(
    z.object({
      id: z.uuid(),
      question: z.string().min(1),
      answer: z.string().min(1),
      at: z.string(),
      by: z.string().nullable().default(null),
      edited: z.boolean().default(false),
    }),
  ),
})
export type CandidateAnswers = z.infer<typeof candidateAnswersSchema>
export type OpeningGuidance = z.infer<typeof openingGuidanceSchema>

export const rejectionRowSchema = z.object({
  applicationId: z.uuid(),
  candidate: z.object({ name: z.string().min(1) }),
  stage: z.string().min(1).nullable(),
  reason: z.string().nullable(),
  score: score.nullable(),
  byAgent: z.boolean(),
  by: personRefSchema.nullable(),
  rejectedAt: z.iso.datetime().nullable(),
  criteria: z.array(z.object({ criterion: z.string().min(1), met: z.boolean(), note: z.string().min(1) })),
  citesProtected: z.boolean(),
})
export type RejectionRow = z.infer<typeof rejectionRowSchema>
export const openingPersonSchema = z.object({
  id: z.uuid(),
  candidate: z.object({ name: z.string().min(1) }),
  stage: z.string().min(1),
  status: z.enum(['active', 'rejected', 'hired', 'withdrawn']),
  score: score.nullable(),
  createdAt: z.iso.datetime({ offset: true }),
})
export type OpeningPerson = z.infer<typeof openingPersonSchema>
export const openingPeopleSchema = z.object({ applications: z.array(openingPersonSchema) })

export const rejectionsReviewSchema = z.object({
  rejections: z.array(rejectionRowSchema),
  byStage: z.array(z.object({ stage: z.string().min(1), byAgent: count, byPerson: count })),
})
export type RejectionsReview = z.infer<typeof rejectionsReviewSchema>

export const scenarioKinds = ['cold_call', 'objection', 'callback'] as const
export const scenarioDifficulties = ['easy', 'medium', 'hard'] as const
export const scenarioLimits = {
  lines: { facts: 12, objections: 12, briefing: 8, scorecard: 20 },
  minutes: { min: 1, max: 30 },
} as const

const scenarioText = (max: number) => z.string().trim().min(1).max(max)
export const scenarioInputSchema = z.object({
  title: scenarioText(160),
  kind: z.enum(scenarioKinds),
  difficulty: z.enum(scenarioDifficulties),
  personaName: scenarioText(120),
  personaRole: scenarioText(120),
  schoolName: scenarioText(160),
  persona: z.object({
    greeting: scenarioText(300).optional(),
    manner: scenarioText(1000),
    facts: z.array(scenarioText(400)).max(scenarioLimits.lines.facts),
    objections: z.array(scenarioText(400)).max(scenarioLimits.lines.objections),
    acceptance: scenarioText(1000),
  }),
  briefing: z.array(scenarioText(600)).min(1).max(scenarioLimits.lines.briefing),
  objective: scenarioText(600),
  scorecard: z.array(scenarioText(400)).min(1).max(scenarioLimits.lines.scorecard),
  evalPrompt: scenarioText(4000).nullable(),
  voiceId: scenarioText(64).nullable(),
  estimatedMinutes: z.number().int().min(scenarioLimits.minutes.min).max(scenarioLimits.minutes.max),
})
export type ScenarioInput = z.infer<typeof scenarioInputSchema>

export const scenarioSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  kind: z.enum(scenarioKinds),
  difficulty: z.enum(scenarioDifficulties),
  personaName: z.string().min(1),
  personaRole: z.string().min(1),
  schoolName: z.string().min(1),
  persona: z.object({
    greeting: z.string().min(1).optional(),
    manner: z.string(),
    facts: z.array(z.string()),
    objections: z.array(z.string()),
    acceptance: z.string(),
  }),
  briefing: z.array(z.string()),
  objective: z.string(),
  scorecard: z.array(z.string()),
  evalPrompt: z.string().nullable(),
  voiceId: z.string().nullable(),
  estimatedMinutes: z.number().int().positive(),
  status: z.enum(['active', 'archived']),
})
export type Scenario = z.infer<typeof scenarioSchema>
export const scenariosListSchema = z.object({ scenarios: z.array(scenarioSchema) })
export const scenarioCreatedSchema = z.object({ scenario: scenarioSchema })

export const callStepStatuses = [
  'pending',
  'in_call',
  'processing',
  'retry_available',
  'done',
  'failed',
] as const
export const callStatuses = ['running', 'grading', 'done', 'failed'] as const
export const objectiveOutcomes = ['met', 'partial', 'missed'] as const
export const coachingSchema = z.object({
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  missed: z.array(z.string()),
  score: score.nullable(),
  scorecard: z.array(z.object({ question: z.string(), score: score.nullable(), justification: z.string() })),
  objective: z.object({
    outcome: z.enum(objectiveOutcomes),
    headline: z.string(),
    explanation: z.string(),
  }),
})
export type Coaching = z.infer<typeof coachingSchema>

export const trialCallSchema = z.object({
  id: z.uuid(),
  trialId: z.uuid(),
  step: z.number().int().positive(),
  scenarioId: z.uuid(),
  status: z.enum(callStatuses),
  conversationId: z.string().nullable(),
  coaching: coachingSchema.nullable(),
  score: score.nullable(),
  durationSeconds: count.nullable(),
  error: z.string().nullable(),
  startedAt: z.iso.datetime({ offset: true }),
  firstTurnAt: z.iso.datetime({ offset: true }).nullable(),
  lastTurnAt: z.iso.datetime({ offset: true }).nullable(),
  finishedAt: z.iso.datetime({ offset: true }).nullable(),
  transcript: z.string().nullable(),
})
export type TrialCall = z.infer<typeof trialCallSchema>

export const trialCallsSchema = z.object({
  steps: z.array(
    z.object({
      step: z.number().int().positive(),
      title: z.string().min(1),
      status: z.enum(callStepStatuses),
      calls: z.array(trialCallSchema),
    }),
  ),
})
export type TrialCalls = z.infer<typeof trialCallsSchema>

export const trialExerciseSchema = z.object({
  exercise: z
    .object({
      title: z.string(),
      objective: z.string(),
      base: z.string(),
      tests: z.array(
        z.object({
          id: z.string(),
          testNo: count,
          linesAdded: count,
          linesRemoved: count,
          status: z.enum(['queued', 'running', 'done', 'failed']),
          score: score.nullable(),
          deliveredAt: z.iso.datetime({ offset: true }).nullable(),
          content: z.string().nullable(),
          result: z
            .object({
              targetsDone: count,
              targets: count,
              controlsKept: count,
              controls: count,
              cases: z.array(
                z.object({
                  caseId: z.string(),
                  kind: z.enum(['target', 'control']),
                  label: z.string(),
                  outcome: z.string(),
                  replies: z.array(z.string()),
                  reasons: z.array(z.string()),
                }),
              ),
            })
            .nullable(),
        }),
      ),
    })
    .nullable(),
})
export type TrialExercise = NonNullable<z.infer<typeof trialExerciseSchema>['exercise']>

export const callPlanSchema = z.object({
  scenarioIds: z.array(z.uuid()).min(1).max(3),
  exerciseId: z.uuid().nullable(),
  pitch: z.string().max(1500).nullable(),
  inviteDays: z.number().int().min(1).max(30),
})
export type CallPlan = z.infer<typeof callPlanSchema>
export const callPlanSavedSchema = z.object({ plan: callPlanSchema })
export const openingCallPlanSchema = z.object({
  openingId: z.uuid(),
  title: z.string(),
  plan: callPlanSchema.nullable(),
})
export type OpeningCallPlan = z.infer<typeof openingCallPlanSchema>
export const callPlansSchema = z.object({ openings: z.array(openingCallPlanSchema) })

export const callExerciseInputSchema = z.object({
  title: z.string().min(1).max(160),
  objective: z.string().min(1).max(2000),
  instructions: z.string().min(1).max(4000),
  sectionTitle: z.string().max(160).nullable(),
  baseContent: z.string().min(1).max(40_000),
  cases: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        kind: z.enum(['target', 'control']),
        label: z.string().min(1).max(80),
        summary: z.string().min(1).max(400),
        wrong: z.string().max(400).nullable(),
        history: z
          .array(z.object({ speaker: z.enum(['lead', 'ai']), text: z.string().min(1).max(4000) }))
          .min(1)
          .max(40),
        reference: z.string().min(1).max(4000),
      }),
    )
    .min(2)
    .max(12),
})
export type CallExerciseInput = z.infer<typeof callExerciseInputSchema>
export const callExerciseSchema = callExerciseInputSchema.extend({
  id: z.uuid(),
  status: z.enum(['active', 'archived']),
})
export type CallExerciseEntry = z.infer<typeof callExerciseSchema>
export const callExercisesSchema = z.object({ exercises: z.array(callExerciseSchema) })
export const callExerciseCreatedSchema = z.object({ exercise: callExerciseSchema })

export const callBoardRowSchema = z.object({
  trialId: z.uuid(),
  applicationId: z.uuid(),
  openingId: z.uuid(),
  openingTitle: z.string(),
  minScore: score.nullable(),
  candidateName: z.string(),
  source: z.string().nullable(),
  state: z.enum(['invited', 'in_progress', 'done', 'expired', 'failed']),
  invitedAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  completedAt: z.iso.datetime({ offset: true }).nullable(),
  calls: z.array(z.object({ title: z.string(), score: score.nullable(), durationSeconds: count.nullable() })),
  exercise: z.object({ score: score.nullable(), delivered: z.boolean() }).nullable(),
  stepsDone: count,
  steps: count,
  score: score.nullable(),
  rank: count.nullable(),
  ranked: count,
  decision: z.enum(['open', 'advanced', 'rejected', 'withdrawn']),
  inviteDays: count,
})
export type CallBoardRow = z.infer<typeof callBoardRowSchema>
export const callLinkSchema = z.object({ text: z.string().min(1).nullable(), waitsReply: z.boolean() })
export type CallLink = z.infer<typeof callLinkSchema>
export const callLinkSentSchema = z.object({ sent: z.boolean() })
const teamAverage = { average: score, people: count }
export const teamAveragesSchema = z.object({
  available: z.boolean(),
  scenarios: z.array(
    z.object({
      title: z.string(),
      overall: z.object(teamAverage),
      criteria: z.array(z.object({ question: z.string(), ...teamAverage })),
    }),
  ),
})
export type TeamAverages = z.infer<typeof teamAveragesSchema>
export const callBoardSchema = z.object({ rows: z.array(callBoardRowSchema) })
export type TrialCallStep = TrialCalls['steps'][number]

export const mailboxResults = [
  'connected',
  'other_account',
  'missing_scope',
  'invalid_state',
  'access_denied',
  'oauth_failed',
  'forbidden',
] as const
export type MailboxResult = (typeof mailboxResults)[number]

export const mailboxSchema = z.object({
  available: z.boolean(),
  connected: z.boolean(),
  email: z.string().min(1).nullable().default(null),
  connectedAt: z.iso.datetime({ offset: true }).nullable().default(null),
  needsReconnect: z.boolean().default(false),
})
export type Mailbox = z.infer<typeof mailboxSchema>
export const mailboxDisconnectSchema = z.object({ disconnected: z.boolean() })

export const codingLimits = {
  files: 300,
  fileChars: 3_000_000,
  totalChars: 5_000_000,
  checks: 30,
  minutes: { min: 15, max: 110 },
  budget: { min: 0.5, max: 100 },
  text: { title: 200, brief: 20_000, rubric: 10_000, command: 2_000, checkName: 200, path: 300, model: 100 },
} as const
export const defaultCodingModel = 'anthropic/claude-sonnet-5.5'

const codingText = (max: number) => z.string().trim().min(1).max(max)
const codingPath = codingText(codingLimits.text.path).refine(
  (path) => !path.startsWith('/') && !path.split('/').includes('..') && !path.includes('\0'),
)
const codingFiles = z
  .array(z.object({ path: codingPath, content: z.string().max(codingLimits.fileChars) }))
  .max(codingLimits.files)
  .refine((files) => files.reduce((total, file) => total + file.content.length, 0) <= codingLimits.totalChars)
  .refine((files) => new Set(files.map((file) => file.path)).size === files.length)
export const codingCheckInputSchema = z.object({
  name: codingText(codingLimits.text.checkName),
  command: codingText(codingLimits.text.command),
})
export const challengeInputSchema = z.object({
  title: codingText(codingLimits.text.title),
  brief: codingText(codingLimits.text.brief),
  starterFiles: codingFiles.refine((files) => files.length > 0),
  setupCommand: codingText(codingLimits.text.command).nullable(),
  hiddenFiles: codingFiles,
  checks: z.array(codingCheckInputSchema).min(1).max(codingLimits.checks),
  rubric: codingText(codingLimits.text.rubric),
  model: codingText(codingLimits.text.model),
  durationMinutes: z.number().int().min(codingLimits.minutes.min).max(codingLimits.minutes.max),
  budgetUsd: z.number().min(codingLimits.budget.min).max(codingLimits.budget.max),
})
export type ChallengeInput = z.infer<typeof challengeInputSchema>

const codingFile = z.object({ path: z.string().min(1) })
export const challengeStatuses = ['draft', 'checking', 'error', 'active', 'archived'] as const
export const challengeCheckKeys = [
  'reference_passes',
  'has_reference',
  'starter_fails',
  'no_secrets',
  'no_loose_answers',
  'brief_is_clean',
] as const
export const challengeWarnings: readonly string[] = ['has_reference', 'no_loose_answers', 'brief_is_clean']
export const challengeLevels = ['junior', 'mid', 'senior'] as const
export const challengeKinds = ['code', 'screen'] as const
export const challengeCheckReportSchema = z.object({
  items: z.array(z.object({ key: z.enum(challengeCheckKeys), ok: z.boolean(), detail: z.string() })),
  checkedAt: z.iso.datetime({ offset: true }),
})
export const challengeSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  brief: z.string(),
  starterFiles: z.array(codingFile),
  setupCommand: z.string().nullable(),
  hiddenFiles: z.array(codingFile),
  checks: z.array(z.object({ name: z.string().min(1), command: z.string() })),
  rubric: z.string(),
  model: z.string().min(1),
  durationMinutes: z.number().int().positive(),
  budgetUsd: z.number().nonnegative(),
  status: z.enum(challengeStatuses),
  checkReport: challengeCheckReportSchema.nullable().default(null),
  createdAt: z.iso.datetime({ offset: true }),
  visibleCommand: z.string().nullable().default(null),
  area: z.string().nullable().default(null),
  level: z.enum(challengeLevels).nullable().default(null),
  kind: z.enum(challengeKinds).default('code'),
  traps: z.array(z.object({ label: z.string(), description: z.string().default('') })).default([]),
  usage: z
    .object({
      attempts: z.number().int().nonnegative(),
      averagePassed: z.number().min(0).max(1).nullable(),
    })
    .default({ attempts: 0, averagePassed: null }),
})
export type Challenge = z.infer<typeof challengeSchema>
const challengeFile = codingFile.extend({
  content: z.string(),
  encoding: z.literal('base64').optional(),
})
export type ChallengeFile = z.infer<typeof challengeFile>
export const fullChallengeSchema = challengeSchema.extend({
  starterFiles: z.array(challengeFile),
  hiddenFiles: z.array(challengeFile),
  referenceFiles: z.array(challengeFile).default([]),
})
export type FullChallenge = z.infer<typeof fullChallengeSchema>
export const fullChallengeResultSchema = z.object({ challenge: fullChallengeSchema })
export type ChallengeSettings = Pick<
  Challenge,
  | 'title'
  | 'area'
  | 'level'
  | 'kind'
  | 'durationMinutes'
  | 'budgetUsd'
  | 'model'
  | 'visibleCommand'
  | 'checks'
>
export type ChallengeStatus = (typeof challengeStatuses)[number]
export type ChallengeCheckReport = z.infer<typeof challengeCheckReportSchema>
export const challengeResultSchema = z.object({ challenge: challengeSchema })
export const challengeImportSchema = z.object({ challenge: challengeSchema, ignored: z.array(z.string()) })
export type ChallengeImport = z.infer<typeof challengeImportSchema>
export const challengeImportErrors = [
  'not_zip',
  'encrypted',
  'unsupported',
  'unsafe_path',
  'too_many_files',
  'file_too_large',
  'bad_manifest',
  'missing_brief',
  'no_starter',
  'no_hidden_checks',
  'invalid',
  'too_large',
] as const
export type ChallengeImportErrorCode = (typeof challengeImportErrors)[number]
export const challengeImportErrorSchema = z.object({
  error: z.enum(challengeImportErrors),
  files: z.array(z.string()).default([]),
})
export const challengeZipBytes = 20 * 1024 * 1024
export const challengesListSchema = z.object({ challenges: z.array(challengeSchema) })
export const challengeCreatedSchema = z.object({ challenge: challengeSchema })
export const challengeArchivedSchema = z.object({ archived: z.boolean() })

export const codingAttemptStatuses = ['starting', 'running', 'grading', 'done', 'failed'] as const
export const codingEvaluationSchema = z.object({
  summary: z.string(),
  criteria: z.array(z.object({ label: z.string().min(1), score, comment: z.string() })),
  strengths: z.array(z.string()),
  concerns: z.array(z.string()),
  aiScore: score,
  checksScore: score,
})
export type CodingEvaluation = z.infer<typeof codingEvaluationSchema>
export const codingCheckResultSchema = z.object({
  name: z.string().min(1),
  passed: z.boolean(),
  exitCode: z.number().int(),
  output: z.string(),
  tests: z.object({ passed: z.number().int(), total: z.number().int() }).optional(),
})
export type CodingCheckResult = z.infer<typeof codingCheckResultSchema>
export const codingAiCallSchema = z.object({
  id: z.uuid(),
  model: z.string(),
  prompt: z.string().nullable(),
  response: z.string().nullable(),
  tools: z.array(z.string()),
  inputTokens: count,
  outputTokens: count,
  costUsd: z.number().nonnegative(),
  status: z.number().int(),
  agent: z.string().default('main'),
  createdAt: z.iso.datetime({ offset: true }),
})
export type CodingAiCall = z.infer<typeof codingAiCallSchema>
export const codingDecisions = ['advance', 'talk', 'reject'] as const
export type CodingDecision = (typeof codingDecisions)[number]
export const codingTrapSchema = z.object({ label: z.string().min(1), description: z.string() })
export type CodingTrap = z.infer<typeof codingTrapSchema>
export const codingReviewInputSchema = z.object({
  criteria: z.array(z.object({ label: z.string().min(1), score })),
  traps: z.array(z.object({ label: z.string().min(1), caught: z.boolean() })),
  comment: z.string().nullable(),
})
export type CodingReviewInput = z.infer<typeof codingReviewInputSchema>
export const codingReviewSchema = codingReviewInputSchema.extend({
  reviewerId: z.string().min(1),
  reviewerName: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
})
export type CodingReview = z.infer<typeof codingReviewSchema>
export const codingReviewsSchema = z.object({
  reviews: z.array(codingReviewSchema),
  reviewerScore: score.nullable(),
})
export type CodingReviews = z.infer<typeof codingReviewsSchema>
export const codingDecisionResultSchema = z.object({
  decision: z.enum(codingDecisions).nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.iso.datetime({ offset: true }).nullable(),
})
export type CodingDecisionResult = z.infer<typeof codingDecisionResultSchema>
export const codingPasteSchema = z.object({
  kind: z.literal('paste'),
  data: z.object({
    source: z.enum(['editor', 'terminal']),
    path: z.string().nullable().default(null),
    chars: count,
  }),
  createdAt: z.iso.datetime({ offset: true }),
})
export type CodingPaste = z.infer<typeof codingPasteSchema>
export const remarkLimits = { message: 2_000, note: 4_000 } as const
export const codingRemarkSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['message', 'note']),
  authorId: z.string(),
  authorName: z.string().nullable(),
  atSeconds: count,
  text: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
})
export type CodingRemark = z.infer<typeof codingRemarkSchema>
export const remarkSavedSchema = z.object({ saved: z.literal(true) })
export const codingDefenseQuestionSchema = z.object({
  question: z.string().min(1),
  why: z.string().min(1),
  goodAnswer: z.string().min(1),
})
export type CodingDefenseQuestion = z.infer<typeof codingDefenseQuestionSchema>
export const codingDefenseSchema = z.object({
  questions: z.array(codingDefenseQuestionSchema).min(1),
  generatedAt: z.iso.datetime({ offset: true }),
})
export type CodingDefense = z.infer<typeof codingDefenseSchema>
export const codingDefenseResultSchema = z.object({ defense: codingDefenseSchema })
export const setupInstallSchema = z.object({
  at: z.iso.datetime({ offset: true }),
  skills: z.array(z.string()),
  claudeMd: z.boolean(),
  mcpServers: z.array(z.string()).default([]),
  failed: z.boolean(),
})
export type SetupInstall = z.infer<typeof setupInstallSchema>
export const broughtSetupSchema = z.object({
  skills: z.array(
    z.object({
      name: z.string(),
      description: z.string().nullable(),
      files: z.array(z.object({ path: z.string(), size: count })),
    }),
  ),
  claudeMd: z.string().nullable(),
  mcpServers: z.array(z.object({ name: z.string(), detail: z.string() })).default([]),
})
export type BroughtSetup = z.infer<typeof broughtSetupSchema>
export const broughtSetupResultSchema = z.object({ setup: broughtSetupSchema })
const changeSummarySchema = z.object({ files: z.array(z.string()), added: count, removed: count })
export type ChangeSummary = z.infer<typeof changeSummarySchema>
export const attemptAgentSchema = z.object({
  key: z.string().min(1),
  name: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  mergedAt: z.iso.datetime({ offset: true }).nullable(),
  closedAt: z.iso.datetime({ offset: true }).nullable(),
  hasRecording: z.boolean().default(false),
  changes: z
    .object({ merged: changeSummarySchema.nullable(), pending: changeSummarySchema.nullable() })
    .nullable()
    .default(null),
})
export type AttemptAgent = z.infer<typeof attemptAgentSchema>

export const codingAttemptSchema = z.object({
  id: z.uuid(),
  status: z.enum(codingAttemptStatuses),
  startedAt: z.iso.datetime({ offset: true }),
  deadlineAt: z.iso.datetime({ offset: true }),
  submittedAt: z.iso.datetime({ offset: true }).nullable(),
  finishedAt: z.iso.datetime({ offset: true }).nullable(),
  budgetUsd: z.number().nonnegative(),
  spentUsd: z.number().nonnegative(),
  failed: z.boolean(),
  challengeTitle: z.string().min(1).nullable(),
  position: count.default(0),
  score: score.nullable(),
  error: z.string().nullable(),
  checks: z.array(codingCheckResultSchema).nullable(),
  evaluation: codingEvaluationSchema.nullable(),
  diff: z.string().nullable(),
  aiCalls: z.array(codingAiCallSchema),
  hasRecording: z.boolean().default(false),
  agents: z.array(attemptAgentSchema).default([]),
  pastes: z.array(codingPasteSchema).default([]),
  saves: z.array(z.iso.datetime({ offset: true })).default([]),
  remarks: z.array(codingRemarkSchema).default([]),
  setup: setupInstallSchema.nullable().default(null),
  defense: codingDefenseSchema.nullable().default(null),
  traps: z.array(codingTrapSchema).default([]),
  reviews: z.array(codingReviewSchema).default([]),
  reviewerScore: score.nullable().default(null),
  decision: z.enum(codingDecisions).nullable().default(null),
  decidedBy: z.string().nullable().default(null),
  decidedAt: z.iso.datetime({ offset: true }).nullable().default(null),
})
export type CodingAttempt = z.infer<typeof codingAttemptSchema>
export const codingPrepReportSchema = z.object({
  sections: z.array(z.object({ title: z.string(), read: z.boolean() })),
  openedAt: z.iso.datetime({ offset: true }).nullable(),
  seenAt: z.iso.datetime({ offset: true }).nullable(),
  practiceOffered: z.boolean(),
  practice: z
    .object({
      free: z.boolean(),
      title: z.string().nullable(),
      running: z.boolean(),
      minutes: count,
      prompts: count,
    })
    .nullable(),
})
export type CodingPrepReport = z.infer<typeof codingPrepReportSchema>
export const codingAttemptsSchema = z.object({
  attempts: z.array(codingAttemptSchema),
  prep: codingPrepReportSchema.nullable().default(null),
})
export type CodingTrialReport = z.infer<typeof codingAttemptsSchema>

export const maxExtraMinutes = 240
export const extendSteps = [5, 10, 15, 30, 60] as const
export const liveAttemptSchema = z.object({
  id: z.uuid(),
  trialId: z.uuid(),
  candidateName: z.string(),
  openingTitle: z.string(),
  challengeTitle: z.string().min(1).nullable(),
  position: count.default(0),
  status: z.enum(codingAttemptStatuses),
  startedAt: z.iso.datetime({ offset: true }),
  deadlineAt: z.iso.datetime({ offset: true }),
  submittedAt: z.iso.datetime({ offset: true }).nullable(),
  budgetUsd: z.number().nonnegative(),
  spentUsd: z.number().nonnegative(),
  failed: z.boolean(),
  aiCut: z.boolean(),
  aiCutAt: z.iso.datetime({ offset: true }).nullable(),
  extraMinutes: z.number().int().nonnegative(),
  practice: z.boolean().default(false),
  browserReleased: z.boolean().default(false),
})
export type LiveAttempt = z.infer<typeof liveAttemptSchema>
export const boardStates = ['waiting', 'live', 'review', 'decided', 'failed', 'expired'] as const
export type BoardState = (typeof boardStates)[number]
export const codingBoardRowSchema = z.object({
  trialId: z.uuid(),
  applicationId: z.uuid(),
  openingId: z.uuid(),
  openingTitle: z.string(),
  candidateName: z.string(),
  state: z.enum(boardStates),
  challenges: z.array(z.string()),
  format: z.enum(codingFormats),
  minutes: z.number().nullable(),
  position: count,
  spentUsd: z.number().nonnegative(),
  budgetUsd: z.number().nonnegative().nullable(),
  invitedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  scheduledAt: z.iso.datetime().nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  passed: count,
  checks: count,
  decision: z.enum(['advance', 'talk', 'reject']).nullable(),
  reviewed: count,
  reviewedByMe: z.boolean(),
  liveAttemptId: z.uuid().nullable(),
})
export type CodingBoardRow = z.infer<typeof codingBoardRowSchema>
export const codingBoardSetSchema = z.object({
  challenges: z.array(z.string()).min(1),
  invited: count,
  took: count,
  reviewed: count,
  advanced: count,
  lastInvitedAt: z.iso.datetime(),
  lastTrialId: z.uuid(),
})
export type CodingBoardSet = z.infer<typeof codingBoardSetSchema>
export const codingBoardSchema = z.object({
  rows: z.array(codingBoardRowSchema),
  sets: z.array(codingBoardSetSchema),
  week: z.object({ invited: count, notStarted: count }),
  month: z.object({ spentUsd: z.number().nonnegative(), limitUsd: z.number().positive() }),
})
export type CodingBoard = z.infer<typeof codingBoardSchema>
export const liveAttemptsSchema = z.object({ attempts: z.array(liveAttemptSchema) })
export const liveAttemptResultSchema = z.object({ attempt: liveAttemptSchema })
export const codingEventSchema = z.object({
  id: z.uuid(),
  kind: z.enum([
    'extend',
    'cut_ai',
    'end',
    'paste',
    'test_run',
    'file_open',
    'browse',
    'agent_open',
    'agent_rename',
    'agent_merge',
    'agent_close',
    'restart',
    'browser_release',
    'browser_change',
  ]),
  actorId: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime({ offset: true }),
})
export type CodingEvent = z.infer<typeof codingEventSchema>
export const liveAgentSchema = z.object({
  key: z.string().min(1),
  status: z.enum(['working', 'waiting', 'idle']),
})
export type LiveAgent = z.infer<typeof liveAgentSchema>
export const liveAgentsSchema = z.object({ agents: z.array(liveAgentSchema) })
export const watchedFilesSchema = z.object({
  files: z.array(z.object({ path: z.string(), size: count, mtime: z.number().optional() })),
})
export type WatchedFile = z.infer<typeof watchedFilesSchema>['files'][number]
export const watchedDocSchema = z.object({
  path: z.string(),
  size: count,
  mtime: z.number().nullable(),
  content: z.string().nullable(),
  tooLarge: z.boolean(),
  binary: z.boolean(),
})
export type WatchedDoc = z.infer<typeof watchedDocSchema>
export const liveSessionSchema = z.object({
  attempt: liveAttemptSchema,
  agents: z.array(attemptAgentSchema).default([]),
  traps: z.array(codingTrapSchema).default([]),
  events: z.array(codingEventSchema),
  aiCalls: z.array(codingAiCallSchema),
  remarks: z.array(codingRemarkSchema).default([]),
  setup: setupInstallSchema.nullable().default(null),
  readOnly: z.boolean().default(false),
  interviewers: z.array(z.string()).default([]),
})
export type LiveSession = z.infer<typeof liveSessionSchema>
export const liveChangesSchema = z.object({ diff: z.string() })

export const prepLimits = {
  howWeWork: 20_000,
  sections: 20,
  sectionTitle: 160,
  sectionBody: 20_000,
  links: 30,
  linkTitle: 200,
  url: 2_000,
  why: 400,
  minutes: { min: 5, max: 120 },
  budget: { min: 0.1, max: 20 },
  monthlyAi: { min: 10, max: 5_000 },
  personAi: { min: 0.5, max: 100 },
  opensDays: { min: 1, max: 60 },
} as const

export const isHttpUrl = (value: string) => /^https?:\/\/\S+$/i.test(value.trim())

export const prepLinkSchema = z.object({
  title: z.string(),
  url: z.string(),
  why: z.string().default(''),
})
export const prepSectionSchema = z.object({
  title: z.string(),
  body: z.string().default(''),
  links: z.array(prepLinkSchema).default([]),
})
export const prepPracticeSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(['free', 'challenge']).default('challenge'),
  challengeId: z.string().nullable().default(null),
  minutes: z.number().default(20),
  budgetUsd: z.number().default(1),
})
export const prepBringSchema = z.object({
  skills: z.boolean().default(true),
  claudeMd: z.boolean().default(true),
  mcpServers: z.boolean().default(true),
})
export const prepKitSchema = z.object({
  howWeWork: z.string().default(''),
  sections: z.array(prepSectionSchema).default([]),
  practice: prepPracticeSchema.default({
    enabled: false,
    mode: 'free',
    challengeId: null,
    minutes: 20,
    budgetUsd: 1,
  }),
  bring: prepBringSchema.default({ skills: true, claudeMd: true, mcpServers: true }),
  monthlyAiUsd: z.number().default(200),
  personAiUsd: z.number().default(50),
  opensDaysBefore: z.number().nullable().default(null),
})
export const codingSpendSchema = z.object({ spentUsd: z.number() })
export type PrepKit = z.infer<typeof prepKitSchema>
export type PrepSection = z.infer<typeof prepSectionSchema>
export type PrepLink = z.infer<typeof prepLinkSchema>
export const prepKitResultSchema = z.object({ kit: prepKitSchema, standard: prepKitSchema })
export const codingEnvironmentSchema = z.object({
  ready: z.boolean(),
  open: z.number().int().nonnegative(),
  ai: z.object({
    last: z.object({ at: z.iso.datetime({ offset: true }), ok: z.boolean() }).nullable(),
    spentUsd: z.number().nonnegative(),
    limitUsd: z.number().positive(),
  }),
})
export type CodingEnvironment = z.infer<typeof codingEnvironmentSchema>
export const codingActions = [
  'challenge_added',
  'challenge_imported',
  'challenge_changed',
  'challenge_published',
  'challenge_unpublished',
  'challenge_archived',
  'kit_saved',
  'extend',
  'cut_ai',
  'end',
  'browser_release',
  'decision',
] as const
export type CodingAction = (typeof codingActions)[number]
export const codingActivitySchema = z.object({
  entries: z.array(
    z.object({
      id: z.string().min(1),
      at: z.iso.datetime({ offset: true }),
      actorName: z.string().nullable(),
      action: z.enum(codingActions),
      target: z.string().nullable(),
      sessionId: z.string().nullable(),
    }),
  ),
})
export type CodingActivityEntry = z.infer<typeof codingActivitySchema>['entries'][number]

export const prospectStatuses = [
  'found',
  'approved',
  'contacted',
  'interested',
  'applied',
  'declined',
  'opted_out',
  'discarded',
  'no_reply',
] as const

export const prospectSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  city: z.string().min(1).nullable(),
  headline: z.string().min(1),
  profileUrl: z.url().nullable(),
  foundVia: z.enum(['web_search', 'linkedin_search', 'past_candidate', 'manual']),
  foundWhere: z.string().min(1),
  why: z.string().min(1),
  hasEmail: z.boolean(),
  status: z.enum(prospectStatuses),
  applicationId: z.uuid().nullable(),
  contactedAt: z.iso.datetime().nullable(),
  repliedAt: z.iso.datetime().nullable(),
  channel: z.enum(['email', 'linkedin', 'by_hand']).nullable().default(null),
  linkedIn: z
    .object({ by: z.string().min(1) })
    .nullable()
    .default(null),
  email: z
    .object({
      subject: z.string().min(1),
      opening: z.string().min(1),
      body: z.string().min(1),
      manual: z.string().default(''),
      note: z.string().default(''),
    })
    .nullable(),
})
export type Prospect = z.infer<typeof prospectSchema>
export const prospectsSchema = z.object({ prospects: z.array(prospectSchema) })
export const sendRoomSchema = z.object({ email: count, linkedIn: count.nullable() })
export type SendRoom = z.infer<typeof sendRoomSchema>
export const prospectFoundSchema = z.object({ found: count, prospects: z.array(prospectSchema) })
export const prospectUpdatedSchema = z.object({ prospect: prospectSchema })
export const prospectsApprovedSchema = z.object({ approved: count })
export type OutreachDraft = { subject: string; opening: string }
export const linkedInConnectionSchema = z.object({
  available: z.boolean(),
  status: z.enum(['connecting', 'active', 'disconnected']).nullable(),
  connectedAt: z.iso.datetime({ offset: true }).nullable(),
  session: z
    .object({
      state: z.enum(['ok', 'down', 'unknown']),
      lastOkAt: z.string().nullable(),
      lastFailedAt: z.string().nullable(),
      failingSince: z.string().nullable(),
      profile: z.object({ name: z.string(), url: z.string() }).nullable(),
    })
    .nullable()
    .optional(),
})
export type LinkedInConnection = z.infer<typeof linkedInConnectionSchema>
export const linkedInLinkSchema = z.object({ url: z.url(), expiresAt: z.string().nullable() })

export const internalEvidenceKinds = ['position', 'team', 'tenure', 'review', 'development'] as const

export const internalMatchSchema = z.object({
  id: z.uuid(),
  status: z.enum(['proposed', 'invited', 'dismissed']),
  person: z
    .object({
      id: z.uuid(),
      name: z.string().min(1),
      position: z.string().nullable(),
      team: z.string().nullable(),
      tenureMonths: z.number().int().nullable(),
    })
    .nullable(),
  leader: z.object({ id: z.uuid(), name: z.string().min(1) }).nullable(),
  why: z.string(),
  evidence: z.array(z.object({ kind: z.enum(internalEvidenceKinds), text: z.string() })),
  message: z.string(),
  leaderNote: z.string().nullable(),
  aiWritten: z.object({ message: z.boolean(), leaderNote: z.boolean() }),
  sentVia: z.enum(['slack', 'by_hand']).nullable(),
  leaderTold: z.boolean(),
  decidedBy: z.string().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  proposedAt: z.iso.datetime(),
})
export type InternalMatch = z.infer<typeof internalMatchSchema>

export const internalMatchesSchema = z.object({
  checkedAt: z.iso.datetime().nullable(),
  canSend: z.boolean(),
  minTenureMonths: z.number().int(),
  matches: z.array(internalMatchSchema),
})
export type InternalMatches = z.infer<typeof internalMatchesSchema>

export const talentPoolEntrySchema = z.object({
  applicationId: z.uuid(),
  name: z.string().min(1),
  city: z.string().nullable(),
  openingTitle: z.string(),
  stageName: z.string(),
  score: z.number().nullable(),
  summary: z.string().nullable(),
  kept: z.enum(['late_stage', 'high_score']),
  at: z.iso.datetime(),
})
export type TalentPoolEntry = z.infer<typeof talentPoolEntrySchema>

export const talentPoolSchema = z.object({
  windowMonths: z.number().int(),
  minScore: z.number(),
  canPropose: z.boolean(),
  openings: z.array(z.object({ id: z.uuid(), title: z.string() })),
  entries: z.array(talentPoolEntrySchema),
  total: z.number().int(),
})
export type TalentPool = z.infer<typeof talentPoolSchema>

export const poolProposedSchema = z.object({ prospectId: z.uuid(), openingId: z.uuid() })

export const conversationRowSchema = z.object({
  applicationId: z.uuid(),
  openingId: z.uuid(),
  candidateName: z.string().min(1),
  openingTitle: z.string().min(1),
  stage: z.string().min(1),
  status: z.enum(['active', 'hired']),
  hold: z
    .object({ by: z.object({ id: z.string().min(1), name: z.string() }), at: z.string().nullable() })
    .nullable(),
  last: z.object({
    body: z.string(),
    direction: z.enum(['inbound', 'outbound']),
    channel: z.enum(['whatsapp', 'email']),
    by: z.object({ id: z.string().min(1), name: z.string() }).nullable(),
    at: z.iso.datetime(),
  }),
  unanswered: z.number().int().min(0),
  replyWaiting: z.boolean().default(false),
  waitingSince: z.iso.datetime().nullable().default(null),
  admission: z
    .object({
      requestId: z.string().min(1),
      steps: z.array(
        z.object({ key: z.string().min(1), name: z.string().min(1), status: z.string().min(1) }),
      ),
    })
    .nullable(),
})
export type ConversationRow = z.infer<typeof conversationRowSchema>

export const conversationsSchema = z.object({
  viewerId: z.string().min(1),
  conversations: z.array(conversationRowSchema),
})
export type Conversations = z.infer<typeof conversationsSchema>

export const journeyKinds = [
  'tenure',
  'probation',
  'review',
  'feedback',
  'development',
  'requirements',
] as const

export const insiderSchema = z.object({
  personId: z.string(),
  name: z.string(),
  markedBy: z.string().nullable(),
  readAt: z.string().nullable(),
  reading: z
    .object({
      suggestion: z.enum(['advance', 'reject', 'unsure']),
      reason: z.string(),
      rows: z.array(
        z.object({
          kind: z.enum(journeyKinds),
          value: z.string(),
          detail: z.string(),
          tone: z.enum(['for', 'watch']),
        }),
      ),
    })
    .nullable(),
})
export type Insider = z.infer<typeof insiderSchema>

export const insiderResponseSchema = z.object({ insider: insiderSchema.nullable() })
