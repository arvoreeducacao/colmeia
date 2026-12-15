import { z } from 'zod'

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
const text = (max: number) => z.string().trim().min(1).max(max)

export const lessonKinds = ['judge', 'point', 'conversation', 'choose', 'challenge'] as const
export type LessonKind = (typeof lessonKinds)[number]

export const optionSchema = z.object({
  id,
  text: text(400),
  correct: z.boolean(),
  feedback: text(400).nullable().default(null),
})

export const exerciseSchema = z
  .object({
    id,
    prompt: text(200),
    from: z
      .object({ name: text(80) })
      .nullable()
      .default(null),
    body: text(2000).nullable().default(null),
    options: z.array(optionSchema).min(1).max(12),
  })
  .refine((exercise) => exercise.options.some((option) => option.correct), { message: 'no correct option' })
  .refine(
    (exercise) => new Set(exercise.options.map((option) => option.id)).size === exercise.options.length,
    {
      message: 'repeated option id',
    },
  )

export const lessonSchema = z.object({
  id,
  title: text(120),
  kind: z.enum(lessonKinds),
  exercises: z.array(exerciseSchema).min(1).max(30),
})

export const unitSchema = z.object({
  id,
  title: text(120),
  icon: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .nullable()
    .default(null),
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
    title: text(120),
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
export type Exercise = Lesson['exercises'][number]
