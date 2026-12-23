import { z } from 'zod'

export const tiers = [
  'general',
  'personal',
  'pay',
  'health',
  'self_declared',
  'development',
  'listening',
] as const
export const tierSchema = z.enum(tiers)
export type Tier = z.infer<typeof tierSchema>

export type SealedTier = Exclude<Tier, 'general'>
export const sealedTiers = tiers.filter((tier): tier is SealedTier => tier !== 'general')

export const roles = ['employee', 'people_team', 'payroll', 'listening_recipient', 'admin'] as const
export const roleSchema = z.enum(roles)
export type Role = z.infer<typeof roleSchema>

export const personStatusSchema = z.enum([
  'candidate_hired',
  'onboarding',
  'active',
  'on_leave',
  'offboarded',
])
export type PersonStatus = z.infer<typeof personStatusSchema>

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const personSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  preferredName: z.string().min(1).nullable(),
  workEmail: z.email(),
  positionId: z.uuid().nullable(),
  teamId: z.uuid().nullable(),
  leaderId: z.uuid().nullable(),
  status: personStatusSchema,
  startDate: calendarDate.nullable(),
  endDate: calendarDate.nullable(),
  seniorityId: z.uuid().nullable().optional(),
  seniorityName: z.string().min(1).nullable().optional(),
})
export type Person = z.infer<typeof personSchema>

export const teamSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  parentId: z.uuid().nullable(),
  leadId: z.uuid().nullable(),
})
export type Team = z.infer<typeof teamSchema>

export const positionSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  level: z.string().min(1).nullable(),
  track: z.enum(['individual', 'leadership']),
  archived: z.boolean().optional(),
  mergedInto: z.uuid().nullable().optional(),
  formerNames: z.array(z.object({ title: z.string(), level: z.string().nullable() })).optional(),
})
export type Position = z.infer<typeof positionSchema>

export const senioritySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  rank: z.number().int(),
  archived: z.boolean(),
})
export type Seniority = z.infer<typeof senioritySchema>

export const timelineEventTypes = [
  'hired',
  'admission_completed',
  'position_changed',
  'team_changed',
  'leader_changed',
  'salary_changed',
  'contact_updated',
  'time_off_approved',
  'leave_started',
  'leave_ended',
  'feedback_given',
  'one_on_one_held',
  'development_alert',
  'review_signed',
  'track_completed',
  'access_granted',
  'access_revoked',
  'offboarded',
] as const
export const timelineEventTypeSchema = z.enum(timelineEventTypes)
export type TimelineEventType = z.infer<typeof timelineEventTypeSchema>

export const timelineEventSchema = z.object({
  id: z.uuid(),
  personId: z.uuid(),
  type: timelineEventTypeSchema,
  occurredAt: z.iso.datetime(),
  source: z.string().min(1),
  tier: tierSchema,
  summary: z.string().min(1).max(280),
  ref: z.string().min(1).nullable(),
})
export type TimelineEvent = z.infer<typeof timelineEventSchema>

export type Viewer = {
  personId: string
  roles: readonly Role[]
  trainingOnly?: true
}
