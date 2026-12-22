import { z } from 'zod'
import { requestStatuses } from '../flows/model.js'
import { lessonKinds } from '../learning/content.js'

export const journeyPhases = ['before', 'first_days', 'ninety_days'] as const
export const journeyPhaseSchema = z.enum(journeyPhases)
export type JourneyPhase = z.infer<typeof journeyPhaseSchema>

export const LAST_DAY = 90

const flowOwner = z.enum(['agent', 'people_team', 'leader', 'payroll', 'person'])

export const conversationSchema = z.object({
  day: z.number(),
  dueOn: z.string(),
  status: z.enum(['scheduled', 'asking', 'ready', 'decided', 'missed', 'closed']),
  held: z.boolean(),
  personAnswered: z.boolean(),
  leaderAnswered: z.boolean(),
})
export type JourneyConversation = z.infer<typeof conversationSchema>

export const contentSchema = z.object({
  trackId: z.string(),
  trackTitle: z.string(),
  lessonId: z.string(),
  title: z.string(),
  kind: z.enum(lessonKinds),
  minutes: z.number().nullable(),
  day: z.number().nullable(),
  required: z.boolean(),
  opensOn: z.string().nullable(),
  state: z.enum(['done', 'now', 'open', 'locked']),
  completedOn: z.string().nullable(),
})
export type JourneyContent = z.infer<typeof contentSchema>

export const boardRowSchema = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  personId: z.string().nullable(),
  status: z.enum(requestStatuses),
  anchorDate: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  waitingOn: z.array(flowOwner),
  waitingSteps: z.array(z.object({ owner: flowOwner, name: z.string(), dueDate: z.string().nullable() })),
  position: z.string().nullable(),
  phase: journeyPhaseSchema.nullable(),
  emails: z.array(
    z.object({ key: z.string(), name: z.string(), dueDate: z.string().nullable(), scheduled: z.boolean() }),
  ),
  decisions: z.number(),
  contents: z.object({ seen: z.number(), total: z.number() }).nullable(),
  conversations: z.array(conversationSchema),
})
export type BoardRow = z.infer<typeof boardRowSchema>

export const boardSchema = z.object({ journeys: z.array(boardRowSchema) })

export const personJourneySchema = z.object({
  phase: journeyPhaseSchema.nullable(),
  contents: z.array(contentSchema).nullable(),
  probation: z.object({ id: z.string(), conversations: z.array(conversationSchema) }).nullable(),
})
export type PersonJourney = z.infer<typeof personJourneySchema>

export const ownJourneySchema = z.object({
  name: z.string(),
  leader: z.string().nullable(),
  startDate: z.string().nullable(),
  phase: journeyPhaseSchema.nullable(),
  contents: z.array(contentSchema),
  conversations: z.array(z.object({ day: z.number(), dueOn: z.string(), answered: z.boolean() })),
  agenda: z.array(
    z.object({ key: z.string(), title: z.string(), startsAt: z.string(), host: z.string().nullable() }),
  ),
})
export type OwnJourney = z.infer<typeof ownJourneySchema>
