import { z } from 'zod'

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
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

export const lessonKinds = ['judge', 'spot', 'choice', 'chat', 'challenge', 'trophy'] as const
export type LessonKind = (typeof lessonKinds)[number]

export const lessonSchema = z
  .object({
    id,
    title: title(120),
    kind: z.enum(lessonKinds),
    tip: title(300).nullable().default(null),
    questions: z.array(questionSchema).min(1).max(30),
  })
  .refine(
    (lesson) => new Set(lesson.questions.map((question) => question.id)).size === lesson.questions.length,
    {
      message: 'repeated question id',
    },
  )

export const unitSchema = z.object({
  id,
  title: title(120),
  icon: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .nullable()
    .default(null),
  framing: z.enum(['scam', 'privacy']).default('scam'),
  lessons: z.array(lessonSchema).min(1).max(30),
})

export const audienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('everyone') }),
  z.object({ kind: z.literal('positions'), positionIds: z.array(z.uuid()).min(1) }),
  z.object({ kind: z.literal('teams'), teamIds: z.array(z.uuid()).min(1) }),
  z.object({ kind: z.literal('leaders') }),
])
export type Audience = z.infer<typeof audienceSchema>

export const trackSchema = z
  .object({
    id,
    title: title(120),
    required: z.boolean().default(false),
    audience: audienceSchema,
    units: z.array(unitSchema).min(1).max(30),
  })
  .refine(
    (track) => {
      const ids = track.units.flatMap((unit) => unit.lessons.map((lesson) => lesson.id))
      return new Set(ids).size === ids.length
    },
    { message: 'repeated lesson id' },
  )

export type Track = z.infer<typeof trackSchema>
export type Unit = Track['units'][number]
export type Lesson = Unit['lessons'][number]

export const answerSchema = z.object({
  verdict: z.enum(['risky', 'safe']).nullable().default(null),
  option: optionIndex.nullable().default(null),
  zones: z.array(id).max(20).default([]),
  items: z.array(id).max(20).default([]),
})
export type Answer = z.infer<typeof answerSchema>
