import { z } from 'zod'
import { allowed } from './guard.js'
import { criteriaLimit, criterionSchema, type SettingsInput } from './model.js'

export const FORBIDDEN_TOPIC = 'forbidden_topic'

export const settingsInputSchema: z.ZodType<SettingsInput> = z
  .object({
    enabled: z.boolean(),
    criteria: z.array(criterionSchema).min(criteriaLimit.min).max(criteriaLimit.max),
    minimum: z.number().int().min(1),
  })
  .superRefine((input, ctx) => {
    if (new Set(input.criteria.map((criterion) => criterion.key)).size !== input.criteria.length)
      ctx.addIssue({ code: 'custom', path: ['criteria'], message: 'criterion keys must be unique' })
    if (input.minimum > input.criteria.length)
      ctx.addIssue({ code: 'custom', path: ['minimum'], message: 'the minimum is above the criteria' })
    input.criteria.forEach((criterion, index) => {
      if (!allowed(`${criterion.name} ${criterion.detail}`))
        ctx.addIssue({ code: 'custom', path: ['criteria', index], message: FORBIDDEN_TOPIC })
    })
  })
