import { z } from 'zod'

export const levels = ['below', 'meets', 'above'] as const
export type Level = (typeof levels)[number]
export const levelSchema = z.enum(levels)

export const axes = ['performance', 'culture'] as const
export type Axis = (typeof axes)[number]

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const keySchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)

export const reviewModelSchema = z
  .object({
    criteria: z
      .array(
        z.object({
          key: keySchema,
          name: z.string().trim().min(1).max(60),
          detail: z.string().trim().max(300),
          axis: z.enum(axes),
        }),
      )
      .min(2)
      .max(10),
  })
  .superRefine((model, ctx) => {
    const keys = new Set(model.criteria.map((criterion) => criterion.key))
    if (keys.size !== model.criteria.length)
      ctx.addIssue({ code: 'custom', path: ['criteria'], message: 'criterion keys must be unique' })
    for (const axis of axes) {
      if (!model.criteria.some((criterion) => criterion.axis === axis))
        ctx.addIssue({ code: 'custom', path: ['criteria'], message: `the model needs a ${axis} criterion` })
    }
  })
export type ReviewModel = z.infer<typeof reviewModelSchema>

export const starterModel: ReviewModel = {
  criteria: [
    {
      key: 'result',
      name: 'Resultado',
      detail: 'Entrega o que o cargo pede no período, com números quando houver.',
      axis: 'performance',
    },
    {
      key: 'autonomy',
      name: 'Autonomia',
      detail: 'Resolve o que é seu sem esperar que alguém puxe, e pede ajuda na hora certa.',
      axis: 'performance',
    },
    {
      key: 'collaboration',
      name: 'Colaboração',
      detail: 'Ajuda quem está perto, ensina quem chega e compartilha o que sabe.',
      axis: 'culture',
    },
    {
      key: 'communication',
      name: 'Comunicação',
      detail: 'Diz o que pensa com clareza e respeito, e combina o que vai fazer.',
      axis: 'culture',
    },
  ],
}

export const cycleInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    periodStart: calendarDate,
    periodEnd: calendarDate,
    signBy: calendarDate,
    calibrationOn: calendarDate,
    conversationsBy: calendarDate,
    minTenureDays: z.number().int().min(0).max(365).default(90),
    selfReview: z.boolean().default(false),
    model: reviewModelSchema.optional(),
  })
  .refine((cycle) => cycle.periodStart < cycle.periodEnd, { message: 'the period must start before it ends' })
  .refine((cycle) => cycle.signBy <= cycle.calibrationOn && cycle.calibrationOn <= cycle.conversationsBy, {
    message: 'signing comes before calibration, and calibration before the conversations',
  })
export type CycleInput = z.infer<typeof cycleInputSchema>

export const contentSchema = z.object({
  criteria: z
    .array(
      z.object({
        key: keySchema,
        level: levelSchema.nullable(),
        text: z.string().trim().max(1000),
      }),
    )
    .max(10),
  strongest: z.string().trim().max(600),
  toDevelop: z.string().trim().max(600),
})
export type ReviewContent = z.infer<typeof contentSchema>

export const placementInputSchema = z.object({ performance: levelSchema, culture: levelSchema })
export type Cell = z.infer<typeof placementInputSchema>

export type Placement = { proposed: Cell | null; calibrated: Cell | null }

export const evidenceKinds = [
  'one_on_one',
  'results_meeting',
  'meeting',
  'feedback',
  'note',
  'hiring',
  'goal',
  'pull_request',
  'task',
] as const
export type EvidenceKind = (typeof evidenceKinds)[number]

export type EvidenceItem = {
  kind: EvidenceKind
  at: string | null
  label: string
  conversationId: string | null
  quote: string | null
}

export type Draft = {
  criteria: { key: string; level: Level | null; text: string; evidence: EvidenceItem[] }[]
  strongest: string
  toDevelop: string
}

export function emptyContent(model: ReviewModel): ReviewContent {
  return {
    criteria: model.criteria.map((criterion) => ({ key: criterion.key, level: null, text: '' })),
    strongest: '',
    toDevelop: '',
  }
}

export function placementOf(model: ReviewModel, content: ReviewContent): Cell | null {
  const axisLevel = (axis: Axis): Level | null => {
    const keys = new Set(model.criteria.filter((criterion) => criterion.axis === axis).map((c) => c.key))
    const chosen = content.criteria.filter((criterion) => keys.has(criterion.key) && criterion.level)
    if (chosen.length === 0) return null
    const mean =
      chosen.reduce((sum, criterion) => sum + levels.indexOf(criterion.level as Level), 0) / chosen.length
    return levels[Math.round(mean)] ?? null
  }
  const performance = axisLevel('performance')
  const culture = axisLevel('culture')
  return performance && culture ? { performance, culture } : null
}

export function sameKeys(model: ReviewModel, content: ReviewContent): boolean {
  const keys = content.criteria.map((criterion) => criterion.key)
  return (
    keys.length === model.criteria.length &&
    new Set(keys).size === keys.length &&
    model.criteria.every((criterion) => keys.includes(criterion.key))
  )
}

export const shortDate = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`
