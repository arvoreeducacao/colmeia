import { z } from 'zod'

export const criteriaLimit = { min: 2, max: 8, name: 60, detail: 300 } as const
export const MIN_RECORDS = 2

export const criterionSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  name: z.string().trim().min(1).max(criteriaLimit.name),
  detail: z.string().trim().max(criteriaLimit.detail),
})
export type Criterion = z.infer<typeof criterionSchema>

export type SettingsInput = { enabled: boolean; criteria: Criterion[]; minimum: number }

export const defaultSettings: SettingsInput = {
  enabled: false,
  minimum: 3,
  criteria: [
    {
      key: 'delivery',
      name: 'Entrega acima do combinado',
      detail: 'O resultado passa do que o cargo pede, em mais de um momento.',
    },
    {
      key: 'team',
      name: 'Faz o time melhor',
      detail: 'Ensina, destrava e melhora o trabalho de quem está perto.',
    },
    {
      key: 'growth',
      name: 'Cresce rápido',
      detail: 'Um ponto de atenção antigo virou ponto forte, ou assumiu algo maior que o cargo.',
    },
    {
      key: 'reference',
      name: 'É referência para outras pessoas',
      detail: 'Mais de uma pessoa, além da liderança, reconhece o trabalho.',
    },
  ],
}

export const evidenceSources = [
  'review',
  'past_review',
  'past_feedback',
  'probation',
  'position',
  'work',
] as const
export type EvidenceSource = (typeof evidenceSources)[number]

export type EvidenceItem = {
  source: EvidenceSource
  name: string | null
  at: string | null
  to: string | null
  text: string
}

export type CitedEvidence = Omit<EvidenceItem, 'text'>

export type StandoutContent = {
  summary: string | null
  criteria: { key: string; name: string; reason: string; evidence: CitedEvidence[] }[]
  total: number
}

export const answers = ['makes_sense', 'does_not_hold'] as const
export type StandoutAnswer = (typeof answers)[number]
export const answerInputSchema = z.object({ answer: z.enum(answers).nullable() })
