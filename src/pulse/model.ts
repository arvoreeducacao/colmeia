import { z } from 'zod'

export const surveyKinds = ['survey', 'pulse'] as const
export type SurveyKind = (typeof surveyKinds)[number]

export const questionKinds = ['scale', 'nps', 'open'] as const
export type QuestionKind = (typeof questionKinds)[number]

export const MAX_PULSE_QUESTIONS = 5
export const MAX_TEXT_LENGTH = 2000
export const REMIND_AFTER_DAYS = 3
export const INVITES_PER_TICK = 40

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const questionSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  text: z.string().trim().min(3).max(300),
  kind: z.enum(questionKinds),
  topic: z.string().trim().min(1).max(60).nullable().default(null),
})
export type Question = z.infer<typeof questionSchema>

const surveyFields = {
  name: z.string().trim().min(3).max(120),
  questions: z.array(questionSchema).min(1).max(40).optional(),
  teamIds: z.array(z.uuid()).min(1).max(200).nullable().default(null),
  opensOn: calendarDate,
  closesOn: calendarDate,
}

const checkSurvey = (
  value: { kind: SurveyKind; questions?: Question[]; opensOn: string; closesOn: string },
  context: z.RefinementCtx,
) => {
  if (value.closesOn < value.opensOn)
    context.addIssue({ code: 'custom', message: 'closesOn is before opensOn', path: ['closesOn'] })
  const keys = (value.questions ?? []).map((question) => question.key)
  if (new Set(keys).size !== keys.length)
    context.addIssue({ code: 'custom', message: 'question keys repeat', path: ['questions'] })
  if (value.kind === 'pulse' && (value.questions?.length ?? 0) > MAX_PULSE_QUESTIONS)
    context.addIssue({ code: 'custom', message: 'a pulse has at most 5 questions', path: ['questions'] })
}

export const surveyInputSchema = z
  .object({ kind: z.enum(surveyKinds), ...surveyFields })
  .superRefine(checkSurvey)
export type SurveyInput = z.infer<typeof surveyInputSchema>

export const draftSchema = z.object({
  values: z.record(z.string(), z.number().int()).default({}),
  texts: z.record(z.string(), z.string()).default({}),
  declined: z.array(z.string()).max(40).optional(),
  asked: z.string().max(600).optional(),
})
export type Draft = z.infer<typeof draftSchema>

export const emptyDraft = (): Draft => ({ values: {}, texts: {} })

export const themesSchema = z.object({
  themes: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        summary: z.string().trim().min(1).max(400),
        tone: z.enum(['positive', 'mixed', 'negative']),
        answers: z.number().int().min(1),
      }),
    )
    .max(8),
})
export type Themes = z.infer<typeof themesSchema>

const agree = (key: string, topic: string, text: string): Question => ({ key, kind: 'scale', topic, text })

export const starterQuestions: Record<SurveyKind, Question[]> = {
  survey: [
    {
      key: 'enps',
      kind: 'nps',
      topic: 'Recomendação',
      text: 'De 0 a 10, quanto você recomendaria trabalhar aqui para uma pessoa amiga?',
    },
    agree('leader_support', 'Liderança', 'Minha liderança me apoia quando eu preciso.'),
    agree('leader_feedback', 'Liderança', 'Recebo feedback que me ajuda a melhorar.'),
    agree('team_voice', 'Time', 'Posso dar minha opinião no time sem medo.'),
    agree('team_collaboration', 'Time', 'As pessoas do meu time colaboram entre si.'),
    agree('workload', 'Carga de trabalho', 'Minha carga de trabalho é sustentável.'),
    agree('recognition', 'Reconhecimento', 'Meu trabalho é reconhecido.'),
    agree('growth', 'Desenvolvimento', 'Vejo como crescer aqui.'),
    agree('purpose', 'Propósito', 'Entendo como meu trabalho ajuda a missão da empresa.'),
    agree('communication', 'Comunicação', 'Fico sabendo a tempo do que muda na empresa.'),
    agree('balance', 'Bem-estar', 'Consigo equilibrar o trabalho e a vida pessoal.'),
    { key: 'keep', kind: 'open', topic: null, text: 'O que a empresa deve manter?' },
    { key: 'change', kind: 'open', topic: null, text: 'O que você mudaria primeiro?' },
  ],
  pulse: [
    agree('wellbeing', 'Bem-estar', 'Estou bem no trabalho nestas últimas semanas.'),
    agree('workload', 'Carga de trabalho', 'Minha carga de trabalho está sustentável.'),
    { key: 'help', kind: 'open', topic: null, text: 'O que mais ajudaria você agora?' },
  ],
}

export const rangeOf = (kind: QuestionKind): [number, number] | null =>
  kind === 'nps' ? [0, 10] : kind === 'scale' ? [1, 5] : null

export function validValue(question: Question, value: number | null | undefined): number | null {
  const range = rangeOf(question.kind)
  if (!range || value === null || value === undefined || !Number.isInteger(value)) return null
  return value >= range[0] && value <= range[1] ? value : null
}

export const answerOf = (draft: Draft): Draft => ({ values: draft.values, texts: draft.texts })

export function isCovered(question: Question, draft: Draft): boolean {
  if (draft.declined?.includes(question.key)) return true
  if (question.kind === 'open') return Boolean(draft.texts[question.key]?.trim())
  return draft.values[question.key] !== undefined
}

export const pendingQuestions = (questions: readonly Question[], draft: Draft) =>
  questions.filter((question) => !isCovered(question, draft))

export function hasAnything(draft: Draft): boolean {
  return Object.keys(draft.values).length > 0 || Object.values(draft.texts).some((text) => text.trim())
}

export function questionStats(question: Question, values: readonly number[]) {
  const distribution: Record<string, number> = {}
  const range = rangeOf(question.kind)
  if (range) for (let value = range[0]; value <= range[1]; value++) distribution[String(value)] = 0
  for (const value of values) distribution[String(value)] = (distribution[String(value)] ?? 0) + 1
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const share = (test: (value: number) => boolean) =>
    Math.round((values.filter(test).length / values.length) * 100)
  return {
    mean: Math.round(mean * 10) / 10,
    favorable: question.kind === 'nps' ? share((value) => value >= 9) : share((value) => value >= 4),
    unfavorable: question.kind === 'nps' ? share((value) => value <= 6) : share((value) => value <= 2),
    score: question.kind === 'nps' ? share((value) => value >= 9) - share((value) => value <= 6) : null,
    distribution,
  }
}
