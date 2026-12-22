import { z } from 'zod'
import { isVoluntaryType } from './model.js'
import type { ReasonName } from './numbers-model.js'
import { knownReasons } from './numbers-model.js'
import { type DecidedBy, decidedBySchema, exitReasonSchema } from './register-model.js'

const oldReasonSchema = z.object({ key: z.string(), decidedBy: decidedBySchema, name: z.string() })

export const oldReasonsSchema = z.object({
  pending: z.array(oldReasonSchema.extend({ suggestedId: z.string().nullable() })),
  merged: z.array(
    oldReasonSchema.extend({ reasonName: z.string(), byName: z.string().nullable(), at: z.string() }),
  ),
  options: z.array(exitReasonSchema),
})
export type OldReasons = z.infer<typeof oldReasonsSchema>

const keySchema = z.string().regex(/^[0-9a-f]{64}$/)
export const mergeInputSchema = z.object({
  pairs: z
    .array(z.object({ key: keySchema, reasonId: z.uuid() }))
    .min(1)
    .max(500)
    .refine((pairs) => new Set(pairs.map((pair) => pair.key)).size === pairs.length),
})
export type MergePair = z.infer<typeof mergeInputSchema>['pairs'][number]
export const undoInputSchema = z.object({ key: keySchema })

export const formerSide = (type: string | null): DecidedBy =>
  type === null || isVoluntaryType(type as Parameters<typeof isVoluntaryType>[0]) ? 'person' : 'company'

const hints: Record<DecidedBy, readonly (readonly [string, RegExp])[]> = {
  person: [
    ['Salário e benefícios', /salari|benefici|remunera|financeir/],
    ['Relação com a liderança', /lideranca|\blider|gestor|gestao|chefia/],
    ['Carga de trabalho', /carga|sobrecarga|excesso|jornada|estresse/],
    ['Crescimento na carreira', /crescimento|promocao|plano de carreira|falta de desenvolvimento/],
    ['Estudos', /estud|faculdade|mestrado|doutorado|intercambio|curso/],
    ['Mudança de área ou de carreira', /mudanca de (area|carreira)|transicao de carreira|outra area/],
    ['Outra oportunidade de trabalho', /oportunidade|proposta|outro emprego|outra empresa|novo emprego/],
    ['Motivos pessoais', /pessoa(l|is)|famil|mudanca de (cidade|pais|estado)/],
  ],
  company: [
    ['Conduta', /conduta|justa causa|comportament|indisciplina/],
    ['Desempenho', /desempenho|performance|baixa entrega|resultado/],
    ['Fim do projeto ou do contrato', /(fim|termino|encerramento) (do|de|da) (projeto|contrato|experiencia)/],
    ['Reestruturação do time', /reestrutura|reorganiza|corte|reducao|extincao/],
  ],
}

const plain = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export function suggestReason(decidedBy: DecidedBy, name: string, list: readonly ReasonName[]) {
  const known = knownReasons(list)
  const matches = hints[decidedBy].filter(([, pattern]) => pattern.test(plain(name)))
  return matches.length === 1 && matches[0] ? (known(decidedBy, matches[0][0]) ?? null) : null
}
