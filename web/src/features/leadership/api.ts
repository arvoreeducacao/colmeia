import { z } from 'zod'
import { rubricDefinitionSchema } from '../../../../src/conversations/rubric.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const conversationsApi = '/api/conversations'

export const periodKeys = ['15d', 'month', 'quarter'] as const
export const periodKeySchema = z.enum(periodKeys)
export type PeriodKey = z.infer<typeof periodKeySchema>

export type RubricDefinition = z.infer<typeof rubricDefinitionSchema>
export type RubricPartKey = keyof RubricDefinition['parts']
export type RubricCriterion = RubricDefinition['parts'][RubricPartKey]['criteria'][number]

const meetingPartSchema = z.enum(['one_on_one', 'results_meeting'])
const kindSchema = z.enum(['one_on_one', 'results_meeting', 'other'])
export type ConversationKind = z.infer<typeof kindSchema>

const personBriefSchema = z.object({ id: z.string(), name: z.string(), preferredName: z.string().nullable() })
export type PersonBrief = z.infer<typeof personBriefSchema>

const leaderBriefSchema = personBriefSchema.extend({
  positionTitle: z.string().nullable(),
  teamName: z.string().nullable(),
})

const periodSchema = z.object({ key: periodKeySchema, from: z.string(), to: z.string(), days: z.number() })
const rubricRefSchema = z.object({ version: z.number() }).nullable()

export const contactSchema = z.object({
  person: personBriefSchema,
  lastAt: z.string().nullable(),
  channel: z.enum(['meeting', 'chat', 'note']).nullable(),
  kind: kindSchema.nullable(),
  daysWithout: z.number().nullable(),
  late: z.boolean(),
  inPeriod: z.boolean(),
  weeks: z.array(z.number()).default([]),
})
export type Contact = z.infer<typeof contactSchema>

const alertSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no_conversation'), people: z.number(), days: z.number() }),
  z.object({ kind: z.literal('weak_criterion'), part: meetingPartSchema, key: z.string(), name: z.string() }),
])
export type LeaderAlert = z.infer<typeof alertSchema>

export const criterionAggregateSchema = z.object({
  part: meetingPartSchema,
  key: z.string(),
  name: z.string(),
  met: z.number(),
  total: z.number(),
})
export type CriterionAggregate = z.infer<typeof criterionAggregateSchema>

export const leaderSummarySchema = z.object({
  leader: leaderBriefSchema,
  people: z.number(),
  talkedWith: z.number(),
  contacts: z.array(contactSchema),
  score: z.number().nullable(),
  previousScore: z.number().nullable(),
  meetings: z.object({ oneOnOnes: z.number(), resultsMeetings: z.number() }),
  feedbacks: z.object({
    given: z.number(),
    withExample: z.number(),
    criteria: z
      .array(z.object({ key: z.string(), name: z.string(), met: z.number(), total: z.number() }))
      .default([]),
  }),
  agenda: z.object({ oneOnOnes: z.number(), withAgenda: z.number() }),
  criteria: z.array(criterionAggregateSchema),
  alerts: z.array(alertSchema),
})
export type LeaderSummary = z.infer<typeof leaderSummarySchema>

export const leadersSchema = z.object({
  period: periodSchema,
  rubric: rubricRefSchema,
  totals: z.object({
    leaders: z.number(),
    talkedWithEveryone: z.number(),
    averageScore: z.number().nullable(),
    feedbacks: z.object({ given: z.number(), withExample: z.number() }),
    agenda: z.object({ oneOnOnes: z.number(), withAgenda: z.number() }),
  }),
  leaders: z.array(leaderSummarySchema),
})
export type Leaders = z.infer<typeof leadersSchema>

const criterionResultSchema = z.object({ key: z.string(), name: z.string(), met: z.boolean() })

export const leaderContentSchema = z.object({
  meetings: z.array(
    z.object({
      id: z.string(),
      kind: kindSchema,
      heldAt: z.string(),
      minutes: z.number().nullable(),
      person: personBriefSchema.nullable(),
      score: z.number().nullable(),
      criteria: z.array(criterionResultSchema.extend({ at: z.number().nullable() })),
    }),
  ),
  feedbacks: z.array(
    z.object({
      id: z.string(),
      conversationId: z.string(),
      receiver: personBriefSchema,
      givenAt: z.string(),
      quote: z.string(),
      criteria: z.array(criterionResultSchema),
      suggestion: z.string().nullable(),
    }),
  ),
})
export type LeaderContent = z.infer<typeof leaderContentSchema>

export const calendarItemSchema = z.object({
  person: personBriefSchema,
  startsAt: z.string(),
  status: z.enum(['scheduled', 'held', 'cancelled']),
})
export type CalendarItem = z.infer<typeof calendarItemSchema>

export const leaderSchema = z.object({
  period: periodSchema,
  rubric: rubricRefSchema,
  summary: leaderSummarySchema,
  content: leaderContentSchema.nullable(),
  calendar: z.array(calendarItemSchema).nullable().default(null),
})
export type LeaderView = z.infer<typeof leaderSchema>

export const mineSchema = z.object({
  period: periodSchema,
  conversations: z.array(
    z.object({
      id: z.string(),
      kind: kindSchema,
      heldAt: z.string(),
      minutes: z.number().nullable(),
      role: z.enum(['leader', 'led', 'participant']),
      with: z.array(personBriefSchema),
      score: z.number().nullable(),
    }),
  ),
})
export type Mine = z.infer<typeof mineSchema>
export type MyConversation = Mine['conversations'][number]

export const conversationSchema = z.object({
  id: z.string(),
  channel: z.enum(['meeting', 'chat']),
  kind: kindSchema,
  heldAt: z.string(),
  minutes: z.number().nullable(),
  link: z.string().nullable(),
  leader: personBriefSchema.nullable(),
  person: personBriefSchema.nullable(),
  participants: z.array(personBriefSchema),
  rubricVersion: z.number().nullable(),
  score: z.number().nullable(),
  criteria: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      detail: z.string().nullable(),
      met: z.boolean(),
      at: z.number().nullable(),
      note: z.string().nullable(),
    }),
  ),
  agreements: z.array(z.string()),
  feedbacks: z.array(
    z.object({
      id: z.string(),
      giver: personBriefSchema,
      receiver: personBriefSchema,
      at: z.number().nullable(),
      quote: z.string(),
      criteria: z.array(criterionResultSchema),
      suggestion: z.string().nullable(),
    }),
  ),
})
export type Conversation = z.infer<typeof conversationSchema>

export const rubricVersionSchema = z.object({
  version: z.number(),
  definition: rubricDefinitionSchema,
  source: z.enum(['starter', 'agent', 'person']),
  savedBy: z.string().nullable(),
  savedAt: z.string(),
  publishedBy: z.string().nullable(),
  publishedAt: z.string().nullable(),
  effectiveFrom: z.string().nullable(),
})
export type RubricVersion = z.infer<typeof rubricVersionSchema>

export const rubricSchema = z.object({
  current: rubricVersionSchema.nullable(),
  draft: rubricVersionSchema.nullable(),
  versions: z.array(rubricVersionSchema),
})
export type Rubric = z.infer<typeof rubricSchema>

export const conductAlertSchema = z.object({
  id: z.string(),
  kind: z.string(),
  conversationId: z.string(),
  heldAt: z.string(),
  atSecond: z.number().nullable(),
  moments: z.array(z.number()).default([]),
  link: z.string().nullable(),
  participants: z.array(personBriefSchema),
  category: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
  sealed: z
    .object({
      subject: z.object({ kind: z.literal('case'), id: z.string(), field: z.string() }),
      ciphertext: z.string(),
      keyId: z.string().nullable(),
      envelope: z.string().nullable(),
    })
    .nullable()
    .default(null),
  raisedAt: z.string(),
  seenAt: z.string().nullable(),
})
export type ConductAlert = z.infer<typeof conductAlertSchema>
export type ConductRow = ConductAlert & { ids?: readonly string[] }

const momentsOf = (alert: ConductRow) =>
  alert.moments.length > 0 ? alert.moments : alert.atSecond === null ? [] : [alert.atSecond]

export function groupConductAlerts(alerts: readonly ConductRow[]): ConductRow[] {
  const byConversation = new Map<string, ConductRow[]>()
  for (const alert of alerts) {
    const group = byConversation.get(alert.conversationId)
    if (group) group.push(alert)
    else byConversation.set(alert.conversationId, [alert])
  }
  return [...byConversation.values()].map((group) => {
    const open = group.filter((alert) => alert.seenAt === null)
    const used = open.length > 0 ? open : group
    const lead = [...used].sort((a, b) => (a.atSecond ?? 0) - (b.atSecond ?? 0))[0] as ConductRow
    const moments = [...new Set(used.flatMap(momentsOf))].sort((a, b) => a - b)
    return {
      ...lead,
      atSecond: moments[0] ?? lead.atSecond,
      moments,
      ids: used.flatMap((alert) => alert.ids ?? [alert.id]),
      seenAt: open.length > 0 ? null : lead.seenAt,
    }
  })
}
const alertsSchema = z.object({ alerts: z.array(conductAlertSchema) })

const dev = import.meta.env.DEV
const examples = () => import('./example-data.js')
const withPeriod = (path: string, period: PeriodKey) => `${path}?period=${encodeURIComponent(period)}`

export const loadLeaders = (period: PeriodKey, signal: AbortSignal) =>
  fetchJsonOr(withPeriod(`${conversationsApi}/leaders`, period), leadersSchema, {
    signal,
    fallback: dev ? async () => (await examples()).leadersExample(period) : undefined,
  })

export const loadLeader = (id: string, period: PeriodKey, viewerId: string, signal: AbortSignal) =>
  fetchJsonOr(withPeriod(`${conversationsApi}/leaders/${encodeURIComponent(id)}`, period), leaderSchema, {
    signal,
    fallback: dev ? async () => (await examples()).leaderExample(id, period, viewerId) : undefined,
  })

export const loadMine = (period: PeriodKey, signal: AbortSignal) =>
  fetchJsonOr(withPeriod(`${conversationsApi}/mine`, period), mineSchema, {
    signal,
    fallback: dev ? async () => (await examples()).mineExample(period) : undefined,
  })

export const loadConversation = (id: string, signal: AbortSignal) =>
  fetchJsonOr(`${conversationsApi}/${encodeURIComponent(id)}`, conversationSchema, {
    signal,
    fallback: dev ? async () => (await examples()).conversationExample(id) : undefined,
  })

export const loadRubric = (signal: AbortSignal) =>
  fetchJsonOr(`${conversationsApi}/rubric`, rubricSchema, {
    signal,
    fallback: dev ? async () => (await examples()).rubricExample() : undefined,
  })

export const loadConductAlerts = (signal: AbortSignal) =>
  fetchJsonOr(`${conversationsApi}/alerts`, alertsSchema, {
    signal,
    fallback: dev ? async () => ({ alerts: (await examples()).conductAlertsExample() }) : undefined,
  }).then((body) => groupConductAlerts(body.alerts))

export class SendError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`conversations request failed with ${status}`)
  }
}

async function send<Schema extends z.ZodType>(
  method: 'POST' | 'PUT',
  path: string,
  schema: Schema,
  payload: unknown,
  fetcher: typeof fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new SendError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return schema.parse(await response.json())
}

export const saveRubricDraft = (definition: RubricDefinition, fetcher: typeof fetch = fetch) =>
  send('PUT', `${conversationsApi}/rubric/draft`, rubricVersionSchema, { definition }, fetcher)

export const draftRubricWithAi = (material: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${conversationsApi}/rubric/draft/ai`, rubricVersionSchema, { material }, fetcher)

export const publishRubric = (fetcher: typeof fetch = fetch) =>
  send('POST', `${conversationsApi}/rubric/publish`, rubricVersionSchema, {}, fetcher)

export const markConductSeen = (id: string, fetcher: typeof fetch = fetch) =>
  send(
    'POST',
    `${conversationsApi}/alerts/${encodeURIComponent(id)}/seen`,
    z.object({ ok: z.boolean() }),
    {},
    fetcher,
  )

export type NoteInput = {
  personId: string
  heldWith: string | null
  heldOn: string
  kind: 'conversation' | 'feedback'
  text: string
}

export const writeNote = (note: NoteInput, fetcher: typeof fetch = fetch) =>
  send('POST', `${conversationsApi}/notes`, z.object({ id: z.string() }).loose(), note, fetcher)
