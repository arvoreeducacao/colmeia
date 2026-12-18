import { z } from 'zod'

export const MIN_TENURE_DAYS = 365
export const MAX_INTERNAL_PICKS = 3
export const MAX_POOL_PICKS = 3
export const POOL_WINDOW_DAYS = 730
export const POOL_MIN_SCORE = 7

export type ReviewLevel = 'below' | 'meets' | 'above'

export type LastReview = {
  cycle: string
  signedAt: string | null
  performance: ReviewLevel | null
  culture: ReviewLevel | null
  strongest: string
}

export type ProbationSignal = {
  status: 'open' | 'confirmed' | 'ended' | 'cancelled'
  startDate: string
  closedAt: string | null
}

export type FeedbackNote = { situation: string; behavior: string; impact: string }

export type InternalSignals = {
  inProbation(personId: string): Promise<boolean>
  lastReview(personId: string): Promise<LastReview | null>
  aims(personId: string): Promise<string[]>
  probation?(personId: string): Promise<ProbationSignal | null>
  feedback?(personId: string): Promise<FeedbackNote[]>
}

export const noSignals: InternalSignals = {
  inProbation: async () => false,
  lastReview: async () => null,
  aims: async () => [],
  probation: async () => null,
  feedback: async () => [],
}

export const evidenceKinds = ['position', 'team', 'tenure', 'review', 'development'] as const
export type EvidenceKind = (typeof evidenceKinds)[number]

export const evidenceSchema = z.object({
  kind: z.enum(evidenceKinds),
  text: z.string().trim().min(1).max(240),
})
export type Evidence = z.infer<typeof evidenceSchema>

export const reasonsSchema = z.object({
  why: z.string().trim().min(1).max(400),
  evidence: z.array(evidenceSchema).min(1).max(4),
})
export type Reasons = z.infer<typeof reasonsSchema>

export const internalMatchOutputSchema = z.object({
  picks: z
    .array(
      reasonsSchema.extend({
        ref: z.string().min(1).max(10),
        message: z.string().trim().min(1).max(1200),
        leaderNote: z.string().trim().min(1).max(800),
      }),
    )
    .max(MAX_INTERNAL_PICKS),
})

export const poolPickOutputSchema = z.object({
  picks: z
    .array(z.object({ ref: z.string().min(1).max(10), why: z.string().trim().min(1).max(400) }))
    .max(MAX_POOL_PICKS),
})

export const editInputSchema = z
  .object({
    message: z.string().trim().min(1).max(2000).optional(),
    leaderNote: z.string().trim().min(1).max(1500).optional(),
  })
  .refine((input) => input.message !== undefined || input.leaderNote !== undefined)

export const inviteInputSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  leaderNote: z.string().trim().min(1).max(1500).nullable(),
})
export type InviteInput = z.infer<typeof inviteInputSchema>

export const proposeInputSchema = z.object({ openingId: z.uuid() })

export type MatchStatus = 'proposed' | 'invited' | 'dismissed'

export type MatchRow = {
  id: string
  openingId: string
  personId: string
  leaderId: string | null
  status: MatchStatus
  reasons: string
  message: string
  leaderNote: string | null
  messageEdited: boolean
  noteEdited: boolean
  sentVia: 'slack' | 'by_hand' | null
  leaderTold: boolean
  decidedBy: string | null
  decidedAt: string | null
  proposedAt: string
}
