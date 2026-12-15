import { z } from 'zod'

export const inboundEmailSchema = z.object({
  messageId: z.string().min(1).max(998),
  from: z.string().min(1).max(998),
  subject: z.string().max(998),
  text: z.string().max(200_000),
  html: z.string().max(500_000).nullable().default(null),
  receivedAt: z.iso.datetime(),
  senderVerified: z.boolean().nullable().default(null),
})
export type InboundEmail = z.infer<typeof inboundEmailSchema>

export const reviewKinds = ['employee_review', 'interview_review'] as const
export type ReviewKind = (typeof reviewKinds)[number]

export type EmployerReviewAlert = {
  key: string
  source: 'glassdoor'
  kind: ReviewKind
  count: number
  rating: number | null
  title: string | null
  url: string | null
  receivedAt: string
}
