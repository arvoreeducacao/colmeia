import { z } from 'zod'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import { trackEmailsSchema } from './emails-api.js'

export const learningApi = '/api/learning'

export const lessonKind = z.enum([
  'judge',
  'spot',
  'choice',
  'chat',
  'challenge',
  'trophy',
  'video',
  'material',
  'track',
  'survey',
])
export type LessonKind = z.infer<typeof lessonKind>

export const trackTypeSchema = z.object({ id: z.string(), name: z.string() })
export type TrackType = z.infer<typeof trackTypeSchema>

export const trackPath = z.object({
  id: z.string(),
  title: z.string(),
  type: z.string(),
  required: z.boolean(),
  dueOn: z.string().nullable().default(null),
  order: z.enum(['path', 'free']).default('path'),
  done: z.number(),
  total: z.number(),
  completed: z.boolean(),
  completedOn: z.string().nullable().default(null),
  units: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      icon: z.string().nullable(),
      lessons: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          tip: z.string().nullable().default(null),
          kind: lessonKind,
          cases: z.number(),
          minutes: z.number().nullable().default(null),
          day: z.number().nullable().default(null),
          required: z.boolean().default(true),
          linkedTrackId: z.string().nullable().default(null),
          opensOn: z.string().nullable().default(null),
          state: z.enum(['done', 'now', 'open', 'locked']),
        }),
      ),
    }),
  ),
})
export type TrackPath = z.infer<typeof trackPath>
export type PathUnit = TrackPath['units'][number]
export type PathLesson = PathUnit['lessons'][number]

const pointer = z.object({ trackId: z.string(), unitId: z.string(), lessonId: z.string() })
export type LessonPointer = z.infer<typeof pointer>

export const mineSchema = z.object({
  streakDays: z.number(),
  waiting: z.number(),
  current: pointer.nullable(),
  types: z.array(trackTypeSchema),
  tracks: z.array(trackPath),
  security: z
    .object({
      trackId: z.string(),
      points: z.number(),
      reported: z.number(),
      bitten: z.number(),
      baits: z.array(
        z.object({ theme: z.string(), result: z.enum(['clicked', 'submitted', 'reported']), at: z.string() }),
      ),
    })
    .nullable()
    .default(null),
})
export type SecurityNumbers = NonNullable<z.infer<typeof mineSchema>['security']>
export type MyLearning = z.infer<typeof mineSchema>

const trainingStage = z.enum(['done', 'in_progress', 'not_started'])
export type TrainingStage = z.infer<typeof trainingStage>

const emailSummary = z.union([
  z.object({ type: z.literal('bait'), scenarioKeys: z.array(z.string()) }),
  z.object({ type: z.literal('plain'), subject: z.string() }),
])

export const overviewSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    type: z.string(),
    required: z.boolean(),
    dueOn: z.string().nullable().default(null),
    order: z.enum(['path', 'free']).default('path'),
    draft: z.boolean().default(false),
    audience: z.enum([
      'everyone',
      'positions',
      'teams',
      'leaders',
      'people',
      'security_trained',
      'newcomers',
    ]),
    people: z.number(),
    progress: z.number(),
    stages: z.object({ done: z.number(), in_progress: z.number(), not_started: z.number() }),
    units: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        icon: z.string().nullable(),
        progress: z.number(),
        lessons: z.array(
          z.object({ id: z.string(), title: z.string(), kind: lessonKind, cases: z.number() }),
        ),
        steps: z.array(
          z.union([
            z.object({
              id: z.string(),
              title: z.string(),
              kind: lessonKind,
              cases: z.number(),
              minutes: z.number().nullable().default(null),
              day: z.number().nullable().default(null),
              required: z.boolean().default(true),
            }),
            z.object({ id: z.string(), title: z.string(), kind: z.literal('email'), email: emailSummary }),
          ]),
        ),
      }),
    ),
    hasLessons: z.boolean(),
    emails: trackEmailsSchema.nullable(),
  }),
)
export type OverviewStep = TrackOverview['units'][number]['steps'][number]
export type TrackOverview = z.infer<typeof overviewSchema>[number]

const span = z.object({ text: z.string(), clue: z.number().optional(), zone: z.string().optional() })
export type Span = z.infer<typeof span>

const rich = z.union([z.string(), span, z.array(z.union([z.string(), span]))])
export type Rich = z.infer<typeof rich>

const emailCard = z.object({
  channel: z.literal('email'),
  fromName: z.string(),
  fromAddress: rich,
  avatarColor: z.string().optional(),
  time: z.string(),
  subject: rich,
  body: z.array(rich),
  attachment: span.optional(),
  button: z.object({ label: z.string(), url: rich }).optional(),
})
export type EmailCard = z.infer<typeof emailCard>

const chatCard = z.object({
  channel: z.enum(['whatsapp', 'sms']),
  contactName: rich,
  contactDetail: rich.optional(),
  notice: rich.optional(),
  messages: z.array(z.object({ from: z.enum(['them', 'me']), text: rich, time: z.string().optional() })),
})
export type ChatCard = z.infer<typeof chatCard>

const callCard = z.object({
  channel: z.literal('call'),
  callerName: rich,
  callerNumber: rich,
  lines: z.array(rich),
})
export type CallCard = z.infer<typeof callCard>

const card = z.union([emailCard, chatCard, callCard])
export type Card = z.infer<typeof card>

const clue = z.object({ n: z.number(), text: z.string(), tone: z.enum(['danger', 'safe']).optional() })
export type Clue = z.infer<typeof clue>

const questionBase = {
  id: z.string(),
  prompt: z.string(),
  hint: z.object({ ask: z.string(), reply: z.array(rich) }),
  clues: z.array(clue).optional(),
  rightTitle: z.string().optional(),
  wrongTitle: z.string().optional(),
}

const inboxItem = z.object({
  id: z.string(),
  channel: z.enum(['email', 'sms', 'whatsapp']),
  from: z.string(),
  detail: z.string().optional(),
  subject: z.string().optional(),
  preview: z.string(),
  scam: z.boolean().optional(),
  clue: z.number().optional(),
})
export type InboxItem = z.infer<typeof inboxItem>

const question = z.discriminatedUnion('kind', [
  z.object({ ...questionBase, kind: z.literal('judge'), card, answer: z.enum(['risky', 'safe']).optional() }),
  z.object({
    ...questionBase,
    kind: z.literal('choice'),
    card: card.optional(),
    options: z.array(z.string()),
    answer: z.number().optional(),
  }),
  z.object({
    ...questionBase,
    kind: z.literal('spot'),
    card: z.union([emailCard, chatCard]),
    picks: z.number().optional(),
    answer: z.array(z.string()).optional(),
  }),
  z.object({
    ...questionBase,
    kind: z.literal('chat'),
    card: chatCard,
    options: z.array(z.string()),
    answer: z.number().optional(),
  }),
  z.object({ ...questionBase, kind: z.literal('challenge'), items: z.array(inboxItem) }),
])
export type Question = z.infer<typeof question>

const lessonVideo = z.object({
  minutes: z.number(),
  captions: z.boolean(),
  materials: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      detail: z.string().nullable(),
      url: z.string().nullable(),
    }),
  ),
  confirmations: z.array(z.object({ id: z.string(), text: z.string() })),
  url: z.string().nullable().default(null),
})
export type LessonVideo = z.infer<typeof lessonVideo>

export const surveyQuestionSchema = z.object({
  id: z.string(),
  text: z.string(),
  kind: z.enum(['score', 'text']),
})
export type SurveyQuestion = z.infer<typeof surveyQuestionSchema>
export type SurveyValues = Record<string, number | string>

export type Framing = 'scam' | 'privacy'

export const lessonSchema = z.object({
  track: z.object({ id: z.string(), title: z.string() }),
  unit: z.object({
    id: z.string(),
    title: z.string(),
    number: z.number(),
    framing: z.enum(['scam', 'privacy']),
  }),
  lesson: z.object({
    id: z.string(),
    title: z.string(),
    kind: lessonKind,
    tip: z.string().nullable(),
    questions: z.array(question),
    video: lessonVideo.nullable().default(null),
    material: z.object({ url: z.string() }).nullable().default(null),
    linkedTrackId: z.string().nullable().default(null),
    survey: z
      .object({ questions: z.array(surveyQuestionSchema) })
      .nullable()
      .default(null),
  }),
  done: z.boolean().default(false),
  lives: z.number().nullable().default(null),
  contacts: z.object({ report: z.string().nullable(), privacy: z.string().nullable() }),
})
export type LessonView = z.infer<typeof lessonSchema>

export type Answer = {
  verdict: 'risky' | 'safe' | null
  option: number | null
  zones: string[]
  items: string[]
}

export const emptyAnswer: Answer = { verdict: null, option: null, zones: [], items: [] }

export const verdictSchema = z.object({ correct: z.boolean(), question })
export type Verdict = z.infer<typeof verdictSchema>

export const lessonDoneSchema = z.object({
  track: trackPath,
  trackCompleted: z.boolean(),
  streakDays: z.number(),
  points: z.object({ gained: z.number(), total: z.number() }).nullable().default(null),
  next: pointer.nullable(),
})
export type LessonDone = z.infer<typeof lessonDoneSchema>

export const teamSchema = z.array(
  z.object({ id: z.string(), title: z.string(), done: z.number(), total: z.number() }),
)
export type TeamTrack = z.infer<typeof teamSchema>[number]

export const trackPeopleSchema = z.object({
  scope: z.enum(['everyone', 'team']).default('everyone'),
  track: z.object({
    id: z.string(),
    title: z.string(),
    required: z.boolean(),
    dueOn: z.string().nullable().default(null),
    hasPrivacy: z.boolean(),
  }),
  people: z.array(
    z.object({
      personId: z.string(),
      name: z.string(),
      email: z.string(),
      done: z.number(),
      total: z.number(),
      stage: trainingStage,
      privacyDoneOn: z.string().nullable(),
      completedOn: z.string().nullable(),
    }),
  ),
})
export type TrackPeople = z.infer<typeof trackPeopleSchema>
export type TrainingRecord = TrackPeople['people'][number]

export const certificateSchema = z.object({
  person: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  track: z.object({ id: z.string(), title: z.string() }),
  units: z.array(z.object({ title: z.string(), framing: z.enum(['scam', 'privacy']) })),
  completedOn: z.string(),
  organization: z.string().nullable(),
})
export type Certificate = z.infer<typeof certificateSchema>

const examples = () => import('./example-data.js')
const devOnly = <T>(fallback: () => Promise<T>) => (import.meta.env.DEV ? fallback : undefined)

export const lessonPath = (trackId: string, lessonId: string) =>
  `/tracks/${encodeURIComponent(trackId)}/lessons/${encodeURIComponent(lessonId)}`

export const lessonFile = (trackId: string, lessonId: string, name: string) =>
  `${learningApi}${lessonPath(trackId, lessonId)}/files/${encodeURIComponent(name)}`

export const loadMine = (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/me`, mineSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).mineExample),
  })

export const loadTeam = (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/me/team`, teamSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).teamExample),
  })

export const loadTrackTypes = (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/track-types`, z.array(trackTypeSchema), {
    signal,
    fallback: devOnly(async () => (await examples()).trackTypesExample),
  })

export const loadOverview = (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/tracks`, overviewSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).overviewExample),
  })

export const loadLesson = (trackId: string, lessonId: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}${lessonPath(trackId, lessonId)}`, lessonSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).lessonExample),
  })

export async function post<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  payload: unknown,
  fallback: (() => Promise<z.infer<Schema>>) | undefined,
): Promise<z.infer<Schema>> {
  try {
    const response = await fetch(`${learningApi}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!response.ok) throw new ApiError(response.status, path)
    return schema.parse(await response.json())
  } catch (error) {
    const unreachable = !(error instanceof ApiError) || error.status >= 500
    if (fallback && unreachable) return fallback()
    throw error
  }
}

export const checkAnswer = (trackId: string, lessonId: string, questionId: string, answer: Answer) =>
  post(
    `${lessonPath(trackId, lessonId)}/check`,
    verdictSchema,
    { questionId, answer },
    devOnly(async () => (await examples()).checkExample(questionId, answer)),
  )

export const completeLesson = (
  trackId: string,
  lessonId: string,
  answers: Record<string, Answer>,
  confirmed: string[] = [],
  survey: SurveyValues = {},
  firstTry = 0,
) =>
  post(
    `${lessonPath(trackId, lessonId)}/complete`,
    lessonDoneSchema,
    { answers, confirmed, survey, firstTry },
    devOnly(async () => (await examples()).doneExample),
  )

export const loadTrackPeople = (trackId: string, scope: TrackPeople['scope']) => (signal: AbortSignal) =>
  fetchJsonOr(
    `${learningApi}${scope === 'team' ? '/me/team' : ''}/tracks/${encodeURIComponent(trackId)}/people`,
    trackPeopleSchema,
    {
      signal,
      fallback: devOnly(async () => {
        const { teamPeopleExample, trackPeopleExample } = await examples()
        return scope === 'team' ? teamPeopleExample : trackPeopleExample
      }),
    },
  )

export const certificatePath = (trackId: string, personId: string | null) =>
  personId
    ? `/tracks/${encodeURIComponent(trackId)}/people/${encodeURIComponent(personId)}/certificate`
    : `/me/tracks/${encodeURIComponent(trackId)}/certificate`

export const loadCertificate = (trackId: string, personId: string | null) => (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}${certificatePath(trackId, personId)}`, certificateSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).certificateExample),
  })
