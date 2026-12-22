import { z } from 'zod'
import { type FlowDefinition, flowDefinitionSchema } from '../flows/model.js'
import { stepDocument } from '../flows/step-document.js'

export const scriptDeciders = ['person', 'company'] as const
export type ScriptDecider = (typeof scriptDeciders)[number]

export const MAX_GUIDE_LENGTH = 4000

export const scriptExampleInputSchema = z.object({
  decidedBy: z.enum(scriptDeciders),
  definition: flowDefinitionSchema,
})
export type ScriptExampleInput = z.infer<typeof scriptExampleInputSchema>

export const scriptExampleSchema = z.object({ points: z.array(z.string()), replaced: z.boolean() })
export type ScriptExample = z.infer<typeof scriptExampleSchema>

const guideName = 'Roteiro da liderança'
const variants: Record<ScriptDecider, string> = {
  person: 'a pessoa pediu para sair',
  company: 'a empresa decidiu',
}

export const guideTitle = (decidedBy: ScriptDecider) => `${guideName} (${variants[decidedBy]})`

const orderAfter = (lastDay: string) =>
  `Depois, siga esta ordem: ${lastDay}; os próximos passos, com os documentos, a devolução de equipamentos e a entrevista de saída com o time de Gente; quando o e-mail e o Slack fecham; quem a pessoa procura se tiver dúvida; e como encerrar a conversa.`

const guidesWith = (lastDay: string): Record<ScriptDecider, string> => ({
  person: `A pessoa já contou que quer sair. A liderança ouve, agradece e combina a passagem do trabalho, sem pedir que a pessoa justifique a decisão.\n\nComece com respeito e clareza. ${orderAfter(lastDay)}`,
  company: `A pessoa ouve a decisão pela primeira vez nesta conversa. A liderança conta a decisão logo no começo, sem rodeios, e abre espaço para perguntas.\n\nComece com respeito e clareza. ${orderAfter(lastDay)}`,
})

const guides = { employee: guidesWith('o último dia e o aviso'), contractor: guidesWith('o último dia') }

export const defaultGuide = (
  definition: Pick<FlowDefinition, 'contract'>,
  decidedBy: ScriptDecider,
): string => guides[definition.contract === 'pj' ? 'contractor' : 'employee'][decidedBy]

export const isScriptGuide = (title: string) =>
  scriptDeciders.some((decidedBy) => guideTitle(decidedBy) === title)

export const scriptGuide = (
  definition: Pick<FlowDefinition, 'documents' | 'contract'>,
  decidedBy: ScriptDecider,
): string =>
  stepDocument(definition, guideName, variants[decidedBy])?.body ?? defaultGuide(definition, decidedBy)
