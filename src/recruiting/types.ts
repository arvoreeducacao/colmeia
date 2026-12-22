import { z } from 'zod'
import { contractTypeSchema, paySchema, workplaceModeSchema } from '../careers/types.js'
import { stageSchema, type TrialKind } from '../flows/types.js'

export const openingStatuses = ['intake', 'awaiting_approval', 'changes_requested', 'open', 'closed'] as const
export const openingStatusSchema = z.enum(openingStatuses)
export type OpeningStatus = z.infer<typeof openingStatusSchema>

export const intakeSuggestionSchema = z.object({
  option: z.number().int().min(0),
  reason: z.string().min(1),
})

export const intakeQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  options: z.array(z.string().min(1)),
  field: z.string().min(1).nullish(),
  suggestion: intakeSuggestionSchema.nullish(),
})
export type IntakeQuestion = z.infer<typeof intakeQuestionSchema>

export const intakeAnswerSchema = z.object({
  questionId: z.string().min(1),
  answer: z.string().min(1).max(1000),
})
export type IntakeAnswer = z.infer<typeof intakeAnswerSchema>

export const intakeSchema = z.object({
  questions: z.array(intakeQuestionSchema),
  answers: z.array(intakeAnswerSchema),
})
export type Intake = z.infer<typeof intakeSchema>

export const sourcingChannelSchema = z.object({ channel: z.string().min(1), why: z.string().min(1) })

export const assessmentSchema = z.object({
  case: z.string().min(1),
  maxChars: z.number().int().min(100).max(5000),
  timeLimitMinutes: z.number().int().min(5).max(120),
  rubric: z.array(z.string().min(1)).min(1),
})
export type Assessment = z.infer<typeof assessmentSchema>

export const openingDraftSchema = z.object({
  title: z.string().min(1),
  teamName: z.string().min(1).nullable(),
  headcount: z.number().int().positive(),
  workplace: z.object({
    mode: workplaceModeSchema,
    city: z.string().min(1).nullable(),
    onsiteDays: z.number().int().min(0).max(5).nullable(),
  }),
  contract: contractTypeSchema.nullable(),
  pay: paySchema.nullable(),
  payRationale: z.string().min(1),
  summary: z.string().min(1),
  responsibilities: z.array(z.string().min(1)).min(1),
  requirements: z.array(z.string().min(1)).min(1),
  profile: z.object({
    mustHave: z.array(z.string().min(1)),
    niceToHave: z.array(z.string().min(1)),
    dealBreakers: z.array(z.string().min(1)),
  }),
  sourcing: z.object({
    channels: z.array(sourcingChannelSchema).min(1),
    searchQueries: z.array(z.string().min(1)),
    inclusionNotes: z.array(z.string().min(1)).min(1),
  }),
  assessment: assessmentSchema,
  level: z.string().min(1).nullable().default(null),
  affirmative: z.boolean().nullable().default(null),
  affirmativeGroup: z.string().min(1).nullable().default(null),
  urgency: z.string().min(1).nullable().default(null),
  notes: z.string().min(1).nullable().default(null),
})
export type OpeningDraft = z.infer<typeof openingDraftSchema>

const textItemsSchema = z.array(z.string().trim().min(1).max(600)).min(1).max(30)
export const openingTextSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(5000),
  responsibilities: textItemsSchema,
  requirements: textItemsSchema,
})
export type OpeningText = z.infer<typeof openingTextSchema>

export const feedbackChannels = ['email', 'whatsapp_and_email', 'whatsapp_or_email'] as const
export const feedbackChannelSchema = z.enum(feedbackChannels)
export type FeedbackChannel = z.infer<typeof feedbackChannelSchema>

export const messageApprovalChoiceSchema = z.strictObject({
  outreach: z.boolean().optional(),
  conversation: z.boolean().optional(),
  feedback: z.boolean().optional(),
})
export type MessageApprovalChoice = z.infer<typeof messageApprovalChoiceSchema>

export const applicationQuestionSchema = z.object({
  id: z.string().trim().min(1).max(40),
  text: z.string().trim().min(1).max(300),
  options: z.array(z.string().trim().min(1).max(120)).max(8).default([]),
  required: z.boolean().default(false),
})
export type ApplicationQuestion = z.infer<typeof applicationQuestionSchema>

export const applicationQuestionsSchema = z
  .array(applicationQuestionSchema)
  .max(10)
  .refine((questions) => new Set(questions.map((q) => q.id)).size === questions.length)

export const openingSchema = z.object({
  id: z.uuid(),
  slug: z.string().nullable(),
  status: openingStatusSchema,
  title: z.string(),
  teamId: z.uuid().nullable(),
  teamName: z.string().nullable(),
  hiringManagerId: z.uuid(),
  requestedBy: z.uuid(),
  peoplePartnerId: z.uuid().nullable(),
  previousOpeningId: z.uuid().nullable(),
  requestText: z.string(),
  intake: intakeSchema,
  draft: openingDraftSchema.nullable(),
  stages: z.array(stageSchema),
  flowTemplate: z.string(),
  flowVersion: z.number().int(),
  headcount: z.number().int(),
  feedbackChannel: feedbackChannelSchema,
  listed: z.boolean(),
  messageApproval: messageApprovalChoiceSchema,
  applicationQuestions: z.array(applicationQuestionSchema),
  writingAssessmentId: z.uuid().nullable(),
  publishedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type Opening = z.infer<typeof openingSchema>

export const applicationStatuses = ['active', 'rejected', 'hired', 'withdrawn'] as const
export const applicationStatusSchema = z.enum(applicationStatuses)
export type ApplicationStatus = z.infer<typeof applicationStatusSchema>

export const criterionResultSchema = z.object({
  criterion: z.string().min(1),
  met: z.boolean(),
  note: z.string().min(1),
})

export const screeningResultSchema = z.object({
  profile: z.object({ passed: z.boolean(), reasons: z.array(z.string().min(1)).min(1) }),
  assessment: z.object({
    score: z.number().min(0).max(10),
    criteria: z.array(criterionResultSchema).min(1),
  }),
  summary: z.string().min(1),
  suggestedQuestions: z.array(z.string().min(1)),
  candidateFeedback: z.string().min(1),
})
export type ScreeningResult = z.infer<typeof screeningResultSchema>

export const candidateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  city: z.string().nullable(),
  hasPhone: z.boolean(),
})
export type Candidate = z.infer<typeof candidateSchema>

export type CandidateContactField = 'email' | 'phone'

export type CandidateContact = 'name' | 'phone'

export type GivenContact = { name: string; phone: string | null; city: string | null; byPeople?: boolean }

export type ContactDecision = { decision: 'accept' | 'refuse'; name: string | null; phone: string | null }

export type ContactOffer = {
  at: string
  name: { current: string; offered: string } | null
  phone: { current: string | null; offered: string } | null
}

export type NewCandidate = { name: string; email: string; phone: string | null; city: string | null }

export type Application = {
  id: string
  openingId: string
  candidateId: string
  source: string
  stage: string
  status: ApplicationStatus
  screenedAt: string | null
  score: number | null
  screening: ScreeningResult | null
  rejectedAt: string | null
  rejectedStage: string | null
  rejectionReason: string | null
  rejectedBy: string | null
  feedback: string | null
  feedbackStatus: 'pending' | 'sent' | null
  feedbackDueAt: string | null
  feedbackApprovedBy: string | null
  feedbackClaimedAt: string | null
  takenOverBy: string | null
  takenOverAt: string | null
  contactConsentAt: string | null
  createdAt: string
  updatedAt: string
}

export type ApplicationContent = {
  resumeText: string
  assessmentAnswer: string
  resumeFile: string | null
  linkedinUrl: string | null
  answers: string | null
  referredBy: string | null
}

export const applicationAnswerSchema = z.object({
  questionId: z.string().min(1).max(40),
  answer: z.string().trim().min(1).max(2000),
})
export type ApplicationAnswer = z.infer<typeof applicationAnswerSchema>

export const answersOf = (raw: string | null): ApplicationAnswer[] => {
  if (!raw) return []
  const parsed = z.array(applicationAnswerSchema).safeParse(JSON.parse(raw))
  return parsed.success ? parsed.data : []
}

export type ApplicationEvent = {
  id: string
  applicationId: string
  type: string
  actorId: string | null
  summary: string
  data: Record<string, unknown>
  occurredAt: string
}

export type CandidateMessage = {
  id: string
  applicationId: string
  channel: 'whatsapp' | 'email'
  direction: 'outbound' | 'inbound'
  body: string
  externalId: string | null
  sentBy: string | null
  sentAt: string
}

export type ReplyDecision = 'continue' | 'advance' | 'reject'

export type ReplyDraft = {
  id: string
  applicationId: string
  stage: string
  body: string
  decision: ReplyDecision
  reason: string
  createdAt: string
}

export type Interview = {
  id: string
  applicationId: string
  stage: string
  startsAt: string
  endsAt: string
  interviewerIds: string[]
  calendarEventId: string
  meetingUrl: string | null
  status: 'scheduled' | 'cancelled'
}

export type PastDescription = {
  id: string
  title: string
  teamName: string | null
  description: string
  source: string
}

export const RESUME_FILE_BYTES = 5 * 1024 * 1024
const RESUME_FILE_BASE64_CHARS = Math.ceil(RESUME_FILE_BYTES / 3) * 4

export const heardFromOptions = [
  'linkedin',
  'referral',
  'instagram',
  'company_site',
  'job_board',
  'other',
] as const
export type HeardFrom = (typeof heardFromOptions)[number]

export const linkedinUrlSchema = z
  .string()
  .trim()
  .max(300)
  .transform((value) => (/^https?:\/\//i.test(value) ? value : `https://${value}`))
  .pipe(
    z.url({ protocol: /^https?$/, hostname: /^([a-z0-9-]+\.)*linkedin\.com$/i }).transform((value) => {
      const url = new URL(value)
      return `https://${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, '')}`
    }),
  )

export const applicationInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    email: z.email().max(320),
    phone: z.string().trim().min(8).max(30).nullable().default(null),
    city: z.string().trim().min(1).max(120).nullable().default(null),
    source: z.string().trim().min(1).max(60).default('careers_page'),
    resumeText: z.string().trim().max(20000).default(''),
    resumePdf: z.base64().min(1).max(RESUME_FILE_BASE64_CHARS).nullable().default(null),
    resumeDocx: z.base64().min(1).max(RESUME_FILE_BASE64_CHARS).nullable().default(null),
    heardFrom: z.enum(heardFromOptions).nullable().default(null),
    referredBy: z
      .string()
      .trim()
      .max(200)
      .transform((value) => value || null)
      .nullable()
      .default(null),
    linkedinUrl: linkedinUrlSchema.nullable().default(null),
    answers: z.array(applicationAnswerSchema).max(10).default([]),
    assessmentAnswer: z.string().trim().min(1),
    referral: z.string().trim().min(16).max(64).nullable().default(null),
  })
  .refine((input) => input.resumeText.length > 0 || input.resumePdf !== null || input.resumeDocx !== null, {
    path: ['resumeText'],
  })
export type ApplicationInput = z.infer<typeof applicationInputSchema>

export const trialStatuses = ['invited', 'done', 'failed', 'expired'] as const
export type TrialStatus = (typeof trialStatuses)[number]

export const trialResultSchema = z.object({
  summary: z.string().min(1).max(4000),
  durationSeconds: z.number().int().min(0).nullable().default(null),
  criteria: z
    .array(z.object({ label: z.string().min(1).max(200), score: z.number().min(0).max(10) }))
    .max(30)
    .default([]),
  checks: z
    .array(z.object({ text: z.string().min(1).max(400), passed: z.boolean() }))
    .max(30)
    .default([]),
})
export type TrialResult = z.infer<typeof trialResultSchema>

export type Trial = {
  id: string
  applicationId: string
  stage: string
  kind: TrialKind
  externalId: string
  status: TrialStatus
  score: number | null
  result: TrialResult | null
  invitedAt: string
  linkSentAt: string | null
  expiresAt: string
  locale: 'pt' | 'en'
  format: 'live' | 'home'
  scheduledAt: string | null
  completedAt: string | null
}
