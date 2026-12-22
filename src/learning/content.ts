import { z } from 'zod'
import { maxEmailsPerPerson, recurrenceMonths } from './emails/plan.js'

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
const typeId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/)
const title = (max: number) => z.string().trim().min(1).max(max)
const piece = z.string().max(2000)

export const spanSchema = z.object({
  text: z.string().min(1).max(600),
  clue: z.number().int().min(1).max(20).optional(),
  zone: id.optional(),
})
export type Span = z.infer<typeof spanSchema>

export const richSchema = z.union([
  piece.min(1),
  spanSchema,
  z
    .array(z.union([piece, spanSchema]))
    .min(1)
    .max(40),
])
export type Rich = z.infer<typeof richSchema>

export const emailCardSchema = z.object({
  channel: z.literal('email'),
  fromName: title(120),
  fromAddress: richSchema,
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  time: z.string().max(20),
  subject: richSchema,
  body: z.array(richSchema).max(20),
  attachment: spanSchema.optional(),
  button: z.object({ label: title(60), url: richSchema }).optional(),
})

export const chatCardSchema = z.object({
  channel: z.enum(['whatsapp', 'sms']),
  contactName: richSchema,
  contactDetail: richSchema.optional(),
  notice: richSchema.optional(),
  messages: z
    .array(z.object({ from: z.enum(['them', 'me']), text: richSchema, time: z.string().max(20).optional() }))
    .min(1)
    .max(30),
})

export const callCardSchema = z.object({
  channel: z.literal('call'),
  callerName: richSchema,
  callerNumber: richSchema,
  lines: z.array(richSchema).min(1).max(30),
})

export const cardSchema = z.union([emailCardSchema, chatCardSchema, callCardSchema])
export type Card = z.infer<typeof cardSchema>

export const clueSchema = z.object({
  n: z.number().int().min(1).max(20),
  text: title(400),
  tone: z.enum(['danger', 'safe']).optional(),
})
export type Clue = z.infer<typeof clueSchema>

const questionBase = z.object({
  id,
  prompt: title(300),
  clues: z.array(clueSchema).max(20),
  hint: z.object({ ask: title(200), reply: z.array(richSchema).min(1).max(10) }),
  rightTitle: title(120).optional(),
  wrongTitle: title(120).optional(),
})

const options = z.array(title(400)).min(2).max(8)
const optionIndex = z.number().int().min(0).max(7)

export const inboxItemSchema = z.object({
  id,
  channel: z.enum(['email', 'sms', 'whatsapp']),
  from: title(120),
  detail: title(200).optional(),
  subject: title(200).optional(),
  preview: title(400),
  scam: z.boolean(),
  clue: z.number().int().min(1).max(20),
})

const judgeSchema = questionBase.extend({
  kind: z.literal('judge'),
  card: cardSchema,
  answer: z.enum(['risky', 'safe']),
})
const choiceSchema = questionBase.extend({
  kind: z.literal('choice'),
  card: cardSchema.optional(),
  options,
  answer: optionIndex,
})
const spotSchema = questionBase.extend({
  kind: z.literal('spot'),
  card: z.union([emailCardSchema, chatCardSchema]),
  answer: z.array(id).min(1).max(10),
})
const chatSchema = questionBase.extend({
  kind: z.literal('chat'),
  card: chatCardSchema,
  options,
  answer: optionIndex,
})
const challengeSchema = questionBase.extend({
  kind: z.literal('challenge'),
  items: z.array(inboxItemSchema).min(2).max(12),
})

function zonesOf(value: unknown, found: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) zonesOf(item, found)
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.zone === 'string') found.add(record.zone)
    for (const item of Object.values(record)) zonesOf(item, found)
  }
  return found
}

export const questionSchema = z
  .discriminatedUnion('kind', [judgeSchema, choiceSchema, spotSchema, chatSchema, challengeSchema])
  .superRefine((question, ctx) => {
    if (
      (question.kind === 'choice' || question.kind === 'chat') &&
      question.answer >= question.options.length
    ) {
      ctx.addIssue({ code: 'custom', message: 'answer is not an option', path: ['answer'] })
    }
    if (question.kind === 'spot') {
      const zones = zonesOf(question.card)
      if (!question.answer.every((zone) => zones.has(zone))) {
        ctx.addIssue({ code: 'custom', message: 'answer is not a zone of the card', path: ['answer'] })
      }
    }
    if (question.kind === 'challenge' && !question.items.some((item) => item.scam)) {
      ctx.addIssue({ code: 'custom', message: 'challenge without a risky item', path: ['items'] })
    }
  })
export type Question = z.infer<typeof questionSchema>
export type QuestionKind = Question['kind']

export const lessonKinds = [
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
] as const
export type LessonKind = (typeof lessonKinds)[number]

const storedFile = z
  .string()
  .max(200)
  .regex(/^[a-z0-9][a-z0-9_-]*(?:[./][a-z0-9_-]+)*$/)

const webUrl = z.url({ protocol: /^https$/ }).max(500)

const materialUrl = z
  .string()
  .max(500)
  .refine((value) => /^\/(?![/\\])/.test(value) || z.url({ protocol: /^https$/ }).safeParse(value).success, {
    message: 'not a path of this app nor an https address',
  })

const materialBase = { id, title: title(120), detail: title(300).optional() }

export const materialSchema = z.union([
  z.strictObject({ ...materialBase, file: storedFile }),
  z.strictObject({ ...materialBase, url: materialUrl }),
])
export type Material = z.infer<typeof materialSchema>

export const uploadedVideoFolder = 'uploads/videos/'
const uploadedVideo = z.string().regex(/^uploads\/videos\/[0-9a-f-]{36}\.(?:mp4|webm)$/)

export const videoFileName = 'video'
export const captionsFileName = 'captions'

export const videoSchema = z
  .object({
    file: storedFile.optional(),
    url: webUrl.optional(),
    captions: storedFile.optional(),
    minutes: z.number().int().min(1).max(600),
    materials: z
      .array(materialSchema)
      .max(10)
      .refine(
        (materials) => {
          const names = materials.map((material) => material.id)
          return (
            new Set(names).size === names.length &&
            !names.includes(videoFileName) &&
            !names.includes(captionsFileName)
          )
        },
        { message: 'repeated or reserved material id' },
      )
      .default([]),
    confirmations: z
      .array(z.object({ id, text: title(300) }))
      .max(5)
      .default([]),
  })
  .refine((video) => (video.file === undefined) !== (video.url === undefined), {
    message: 'a video is either a stored file or a link',
    path: ['url'],
  })
  .refine(
    (video) =>
      video.file === undefined ||
      video.file.startsWith(uploadedVideoFolder) ||
      video.confirmations.length > 0,
    {
      message: 'a stored video from outside the builder has at least one confirmation',
      path: ['confirmations'],
    },
  )
export type LessonVideo = z.infer<typeof videoSchema>

export const readingSchema = z.object({ url: materialUrl })

export const surveyQuestionSchema = z.object({
  id,
  text: title(200),
  kind: z.enum(['score', 'text']),
})
export type SurveyQuestion = z.infer<typeof surveyQuestionSchema>

export const maxSurveyQuestions = 15

export const surveySchema = z.object({
  questions: z
    .array(surveyQuestionSchema)
    .min(1)
    .max(maxSurveyQuestions)
    .refine((questions) => new Set(questions.map((question) => question.id)).size === questions.length, {
      message: 'repeated question id',
    }),
})
export type Survey = z.infer<typeof surveySchema>

const payloadKinds = ['video', 'material', 'track', 'survey'] as const
const hasPayload = (kind: LessonKind) => (payloadKinds as readonly string[]).includes(kind)

export const lastDay = 120

export const lessonSchema = z
  .object({
    id,
    title: title(120),
    kind: z.enum(lessonKinds),
    tip: title(300).nullable().default(null),
    questions: z.array(questionSchema).max(30).default([]),
    video: videoSchema.optional(),
    material: readingSchema.optional(),
    linkedTrackId: id.optional(),
    survey: surveySchema.optional(),
    day: z.number().int().min(1).max(lastDay).optional(),
    required: z.boolean().optional(),
  })
  .refine((lesson) => (lesson.kind === 'video') === (lesson.video !== undefined), {
    message: 'only a video lesson has a video',
    path: ['video'],
  })
  .refine((lesson) => (lesson.kind === 'material') === (lesson.material !== undefined), {
    message: 'only a material lesson has a material',
    path: ['material'],
  })
  .refine((lesson) => (lesson.kind === 'track') === (lesson.linkedTrackId !== undefined), {
    message: 'only a track lesson points to a track',
    path: ['linkedTrackId'],
  })
  .refine((lesson) => (lesson.kind === 'survey') === (lesson.survey !== undefined), {
    message: 'only a survey lesson has a survey',
    path: ['survey'],
  })
  .refine((lesson) => hasPayload(lesson.kind) === (lesson.questions.length === 0), {
    message:
      'a video, a material, a track and a survey have no quiz questions and every other lesson has at least one',
    path: ['questions'],
  })
  .refine(
    (lesson) => new Set(lesson.questions.map((question) => question.id)).size === lesson.questions.length,
    {
      message: 'repeated question id',
    },
  )

export const baitEmailSchema = z.object({
  type: z.literal('bait'),
  scenarioKeys: z
    .array(z.string().min(1).max(80))
    .min(1)
    .max(20)
    .transform((keys) => [...new Set(keys)]),
})

export const plainEmailSchema = z.object({
  type: z.literal('plain'),
  subject: title(200),
  body: z.array(z.string().trim().min(1).max(2000)).min(1).max(20),
})

export const emailStepSchema = z.object({
  id,
  kind: z.literal('email'),
  title: title(120),
  email: z.discriminatedUnion('type', [baitEmailSchema, plainEmailSchema]),
})
export type EmailStep = z.infer<typeof emailStepSchema>

export const stepSchema = z.union([emailStepSchema, lessonSchema])

const legacyUnit = (value: unknown) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const record = value as Record<string, unknown>
  if (record.steps !== undefined || record.lessons === undefined) return value
  const { lessons, ...rest } = record
  return { ...rest, steps: lessons }
}

const itemBase = {
  required: z.boolean().default(true),
  day: z.number().int().min(1).max(lastDay).optional(),
}

export const itemSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...itemBase,
      kind: z.literal('video'),
      title: title(120),
      detail: title(300).optional(),
      url: webUrl.optional(),
      file: uploadedVideo.optional(),
      minutes: z.number().int().min(1).max(600),
    })
    .refine((item) => (item.url === undefined) !== (item.file === undefined), {
      message: 'a video is either an uploaded file or a link',
      path: ['url'],
    }),
  z.object({
    ...itemBase,
    kind: z.literal('material'),
    title: title(120),
    detail: title(300).optional(),
    url: webUrl,
  }),
  z.object({ ...itemBase, kind: z.literal('track'), trackId: id }),
  z.object({
    ...itemBase,
    kind: z.literal('survey'),
    title: title(120),
    detail: title(300).optional(),
    questions: z
      .array(surveyQuestionSchema.extend({ id: id.optional() }))
      .min(1)
      .max(maxSurveyQuestions),
  }),
])
export type ItemInput = z.infer<typeof itemSchema>

export const unitSchema = z.preprocess(
  legacyUnit,
  z.object({
    id,
    title: title(120),
    icon: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .nullable()
      .default(null),
    framing: z.enum(['scam', 'privacy']).default('scam'),
    steps: z.array(stepSchema).min(1).max(40),
  }),
)

export const audienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('everyone') }),
  z.object({ kind: z.literal('positions'), positionIds: z.array(z.uuid()).min(1).max(200) }),
  z.object({ kind: z.literal('teams'), teamIds: z.array(z.uuid()).min(1).max(200) }),
  z.object({ kind: z.literal('leaders') }),
  z.object({ kind: z.literal('people'), personIds: z.array(z.uuid()).min(1).max(500) }),
  z.object({ kind: z.literal('security_trained') }),
  z.object({ kind: z.literal('newcomers'), since: z.iso.date() }),
])
export type Audience = z.infer<typeof audienceSchema>

const weekday = z.number().int().min(0).max(6)

export const defaultEmailPlan = {
  windowDays: 10,
  gapDays: 14,
  sendDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  repeatAfterDays: 30,
  everyMonths: 0 as (typeof recurrenceMonths)[number],
}

export const emailPlanSchema = z
  .object({
    windowDays: z.number().int().min(1).max(90).default(defaultEmailPlan.windowDays),
    gapDays: z.number().int().min(1).max(90).default(defaultEmailPlan.gapDays),
    sendDays: z
      .array(weekday)
      .min(1)
      .max(7)
      .default(defaultEmailPlan.sendDays)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    startHour: z.number().int().min(0).max(23).default(defaultEmailPlan.startHour),
    endHour: z.number().int().min(1).max(24).default(defaultEmailPlan.endHour),
    repeatAfterDays: z.number().int().min(0).max(365).default(defaultEmailPlan.repeatAfterDays),
    everyMonths: z
      .union(recurrenceMonths.map((months) => z.literal(months)))
      .default(defaultEmailPlan.everyMonths),
  })
  .refine((plan) => plan.endHour > plan.startHour, {
    message: 'end hour before start hour',
    path: ['endHour'],
  })
export type EmailPlan = z.infer<typeof emailPlanSchema>

export type TrackType = { id: string; name: string }

export const defaultTrackTypeId = 'development'
export const onboardingTypeId = 'onboarding'

export const builtInTrackTypes: readonly TrackType[] = [
  { id: onboardingTypeId, name: 'Onboarding' },
  { id: defaultTrackTypeId, name: 'Desenvolvimento' },
  { id: 'year_opening', name: 'Abertura do ano' },
  { id: 'r3_meetings', name: 'Reuniões de R3' },
]

export const trackSchema = z
  .object({
    id,
    title: title(120),
    type: typeId.default(defaultTrackTypeId),
    required: z.boolean().default(false),
    dueOn: z.iso.date().nullable().optional(),
    audience: audienceSchema,
    emailPlan: emailPlanSchema.default(defaultEmailPlan),
    emailReview: z.boolean().optional(),
    order: z.enum(['path', 'free']).optional(),
    status: z.enum(['draft', 'published']).optional(),
    units: z.array(unitSchema).max(30),
  })
  .refine((track) => track.status === 'draft' || track.units.length > 0, {
    message: 'a published track has content',
    path: ['units'],
  })
  .refine(
    (track) => {
      const ids = track.units.flatMap((unit) => unit.steps.map((step) => step.id))
      return new Set(ids).size === ids.length
    },
    { message: 'repeated step id' },
  )
  .refine(
    (track) =>
      track.units.flatMap((unit) => unit.steps).filter((step) => step.kind === 'email').length <=
      maxEmailsPerPerson,
    { message: 'too many e-mail steps' },
  )

export type Track = z.infer<typeof trackSchema>
export type Unit = Track['units'][number]
export type Step = Unit['steps'][number]
export type Lesson = Exclude<Step, EmailStep>

export const isDraft = (track: Pick<Track, 'status'>) => track.status === 'draft'
export const isFree = (track: Pick<Track, 'order'>) => track.order === 'free'

export const isLesson = (step: Step): step is Lesson => step.kind !== 'email'
export const isEmailStep = (step: Step): step is EmailStep => step.kind === 'email'

export function stepsOf(track: Pick<Track, 'units'>): Step[] {
  return track.units.flatMap((unit) => unit.steps)
}

export function emailStepsOf(track: Pick<Track, 'units'>): EmailStep[] {
  return stepsOf(track).filter(isEmailStep)
}

export const answerSchema = z.object({
  verdict: z.enum(['risky', 'safe']).nullable().default(null),
  option: optionIndex.nullable().default(null),
  zones: z.array(id).max(20).default([]),
  items: z.array(id).max(20).default([]),
})
export type Answer = z.infer<typeof answerSchema>
