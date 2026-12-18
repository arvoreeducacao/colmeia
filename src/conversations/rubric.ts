import { z } from 'zod'

export const rubricParts = ['one_on_one', 'results_meeting', 'feedback'] as const
export const rubricPartSchema = z.enum(rubricParts)
export type RubricPart = z.infer<typeof rubricPartSchema>

export const meetingParts = ['one_on_one', 'results_meeting'] as const
export type MeetingPart = (typeof meetingParts)[number]

const keySchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)

export const criterionSchema = z.object({
  key: keySchema,
  name: z.string().trim().min(1).max(80),
  detail: z.string().trim().max(200),
  weight: z.number().int().min(1).max(100),
})
export type Criterion = z.infer<typeof criterionSchema>

const partSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    criteria: z.array(criterionSchema).min(1).max(8),
  })
  .superRefine((part, ctx) => {
    if (new Set(part.criteria.map((criterion) => criterion.key)).size !== part.criteria.length) {
      ctx.addIssue({ code: 'custom', path: ['criteria'], message: 'criterion keys must be unique' })
    }
    if (part.criteria.reduce((sum, criterion) => sum + criterion.weight, 0) !== 100) {
      ctx.addIssue({ code: 'custom', path: ['criteria'], message: 'weights must add up to 100' })
    }
  })

export const rubricDefinitionSchema = z.object({
  parts: z.object({
    one_on_one: partSchema,
    results_meeting: partSchema,
    feedback: partSchema,
  }),
  minimum: z.object({
    oneOnOneEveryDays: z.number().int().min(7).max(90),
    noConversationDays: z.number().int().min(7).max(90),
  }),
})
export type RubricDefinition = z.infer<typeof rubricDefinitionSchema>

export const DEFAULT_NO_CONVERSATION_DAYS = 30
export const EXAMPLE_CRITERION = 'example'
export const AGENDA_CRITERION = 'agenda'

export const starterRubric: RubricDefinition = {
  parts: {
    one_on_one: {
      title: 'O que é um bom 1:1',
      criteria: [
        {
          key: 'result',
          name: 'Falou de resultado',
          detail: 'Número da pessoa ou do time aparece na conversa',
          weight: 25,
        },
        {
          key: 'agreement',
          name: 'Saiu com combinado e prazo',
          detail: 'Quem faz o quê até quando, dito em voz alta',
          weight: 35,
        },
        {
          key: 'attention',
          name: 'Ponto de atenção claro',
          detail: 'A liderança diz o que preocupa, sem rodeio',
          weight: 20,
        },
        {
          key: AGENDA_CRITERION,
          name: 'Liderado trouxe pauta',
          detail: 'A pessoa chega com o que quer falar',
          weight: 20,
        },
      ],
    },
    results_meeting: {
      title: 'O que é uma boa reunião de resultado',
      criteria: [
        {
          key: 'result',
          name: 'Olhou o número do time',
          detail: 'A meta e o resultado da semana aparecem na reunião',
          weight: 40,
        },
        {
          key: 'agreement',
          name: 'Saiu com combinado e prazo',
          detail: 'Cada ação tem dono e data',
          weight: 40,
        },
        {
          key: 'attention',
          name: 'Ponto de atenção claro',
          detail: 'O que está fora do esperado é dito sem rodeio',
          weight: 20,
        },
      ],
    },
    feedback: {
      title: 'O que é um bom feedback',
      criteria: [
        {
          key: EXAMPLE_CRITERION,
          name: 'Exemplo concreto',
          detail: 'Fala de uma situação real, não de um traço da pessoa',
          weight: 40,
        },
        {
          key: 'next_step',
          name: 'Próximo passo',
          detail: 'Diz o que fazer igual ou diferente da próxima vez',
          weight: 30,
        },
        {
          key: 'timely',
          name: 'Perto do fato',
          detail: 'Vem nos dias seguintes à situação',
          weight: 15,
        },
        {
          key: 'behavior',
          name: 'Fala do comportamento',
          detail: 'Sem rótulo sobre quem a pessoa é',
          weight: 15,
        },
      ],
    },
  },
  minimum: { oneOnOneEveryDays: 15, noConversationDays: DEFAULT_NO_CONVERSATION_DAYS },
}

export type CriterionResult = { key: string; met: boolean }

export function partScore(
  definition: RubricDefinition,
  part: RubricPart,
  results: readonly CriterionResult[],
) {
  const criteria = definition.parts[part].criteria
  const met = new Set(results.filter((result) => result.met).map((result) => result.key))
  const known = criteria.filter((criterion) => results.some((result) => result.key === criterion.key))
  if (known.length === 0) return null
  const total = known.reduce((sum, criterion) => sum + criterion.weight, 0)
  const earned = known.filter((criterion) => met.has(criterion.key)).reduce((sum, c) => sum + c.weight, 0)
  return Math.round((earned / total) * 100) / 10
}

export function criterionName(definition: RubricDefinition, part: RubricPart, key: string): string {
  return definition.parts[part].criteria.find((criterion) => criterion.key === key)?.name ?? key
}

export function criterionLabel(
  definition: RubricDefinition | null,
  part: RubricPart,
  key: string,
): { name: string; detail: string | null } {
  const found =
    definition?.parts[part].criteria.find((criterion) => criterion.key === key) ??
    starterRubric.parts[part].criteria.find((criterion) => criterion.key === key)
  return { name: found?.name ?? key, detail: found?.detail || null }
}
