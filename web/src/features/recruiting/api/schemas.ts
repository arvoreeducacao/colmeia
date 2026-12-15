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

export const openingRowSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  team: z.string().min(1),
  headcount: z.number().int().positive(),
  badge: z.string().min(1).nullable(),
  manager: personRefSchema,
  sourcing: z.enum(['inbound', 'outbound']),
  funnel: z.array(z.object({ stageId: z.string().min(1), name: z.string().min(1), count })).min(1),
  goal: z.object({ target: count, reached: count, stageName: z.string().min(1) }),
  dueDate: calendarDate.nullable(),
  now: z.object({ kind: z.enum(['waiting_on_you', 'agent']), summary: z.string().min(1) }).nullable(),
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

export const decisionSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  detail: z.string().min(1).nullable(),
  people: z.array(z.object({ name: z.string().min(1) })),
  options: z
    .array(z.object({ id: z.string().min(1), label: z.string().min(1), primary: z.boolean() }))
    .min(1),
})
export type Decision = z.infer<typeof decisionSchema>

export const activityKinds = ['call', 'schedule', 'filter', 'search', 'message', 'grade', 'other'] as const
export const activitySchema = z.object({
  id: z.uuid(),
  kind: z.enum(activityKinds),
  summary: z.string().min(1),
  at: z.iso.datetime(),
  undoable: z.boolean(),
})
export type Activity = z.infer<typeof activitySchema>

export const openingStageSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  count,
  actor: stageActorSchema,
  now: z.object({ highlight: z.string().min(1).nullable(), detail: z.string().min(1).nullable() }),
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

export const openingSetupSchema = z.object({
  openingId: z.uuid(),
  title: z.string().min(1),
  template: z.string().min(1).nullable(),
  draftChanges: count.nullable(),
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
export const applicationSchema = z.object({
  id: z.uuid(),
  opening: z.object({ id: z.uuid(), title: z.string().min(1) }),
  candidate: z.object({
    name: z.string().min(1),
    headline: z.string().min(1).nullable(),
    city: z.string().min(1).nullable(),
  }),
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
  }),
  allowedActions: z.array(z.enum(['approve_for_offer', 'reject_with_feedback'])),
})
export type Application = z.infer<typeof applicationSchema>

export const assessmentKinds = ['ai_writing', 'simulated_call', 'ai_instructions', 'code', 'data'] as const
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
export type CompanyGuidance = z.infer<typeof companyGuidanceSchema>
export const openingGuidanceSchema = z.object({ company: guidanceEntrySchema, opening: guidanceEntrySchema })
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
export const rejectionsReviewSchema = z.object({
  rejections: z.array(rejectionRowSchema),
  byStage: z.array(z.object({ stage: z.string().min(1), byAgent: count, byPerson: count })),
})
export type RejectionsReview = z.infer<typeof rejectionsReviewSchema>
