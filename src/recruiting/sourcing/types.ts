import { z } from 'zod'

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
export type ProspectStatus = (typeof prospectStatuses)[number]

export type FoundVia = 'web_search' | 'linkedin_search' | 'past_candidate' | 'manual'

export type ProspectChannel = 'email' | 'linkedin' | 'by_hand'

export type Prospect = {
  id: string
  openingId: string
  name: string
  city: string | null
  headline: string | null
  profileUrl: string | null
  foundVia: FoundVia
  foundWhere: string
  why: string
  hasEmail: boolean
  status: ProspectStatus
  thread: string | null
  lastInboundId: string | null
  addedBy: string | null
  approvedBy: string | null
  applicationId: string | null
  contactedAt: string | null
  remindedAt: string | null
  repliedAt: string | null
  channel: ProspectChannel | null
  senderId: string | null
  messagedAt: string | null
  createdAt: string
  updatedAt: string
}

export type NewProspect = {
  openingId: string
  name: string
  city: string | null
  headline: string | null
  profileUrl: string | null
  foundVia: FoundVia
  foundWhere: string
  why: string
  email: string | null
  outreach: string | null
  addedBy: string | null
}

export const foundPersonSchema = z.object({
  name: z.string().min(1).max(200),
  city: z.string().min(1).max(120).nullable(),
  headline: z.string().min(1).max(300),
  profileUrl: z.url().max(500),
  foundWhere: z.string().min(1).max(120),
  why: z.string().min(1).max(600),
  publicEmail: z.email().max(320).nullable(),
})
export type FoundPerson = z.infer<typeof foundPersonSchema>

export const searchOutputSchema = z.object({ people: z.array(foundPersonSchema).max(20) })

export const outreachOutputSchema = z.object({
  subject: z.string().min(1).max(160),
  opening: z.string().min(1).max(1200),
  note: z.string().min(1).max(280).optional(),
})

export const linkedInPickSchema = z.object({
  people: z.array(z.object({ index: z.number().int().min(0), why: z.string().min(1).max(600) })).max(25),
})

export const replyIntents = ['interested', 'question', 'not_now', 'opt_out'] as const
export const replyOutputSchema = z.object({
  intent: z.enum(replyIntents),
  answer: z.string().min(1).max(2000),
  summary: z.string().min(1).max(200),
})

export const manualProspectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.email().max(320).nullable().default(null),
  profileUrl: z.url().max(500).nullable().default(null),
  city: z.string().trim().min(1).max(120).nullable().default(null),
  headline: z.string().trim().min(1).max(300).nullable().default(null),
  foundWhere: z.string().trim().min(1).max(120),
  why: z.string().trim().min(1).max(600),
})
export type ManualProspect = z.infer<typeof manualProspectSchema>
