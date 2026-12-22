import { interpolate } from '../../i18n/format.js'
import type { CallExerciseInput } from './api/schemas.js'
import { messages } from './messages.js'

const text = messages.callExercises.form.errors
type Case = CallExerciseInput['cases'][number]

export const exerciseLimits = {
  title: 160,
  objective: 2000,
  instructions: 4000,
  baseContent: 20_000,
  sectionTitle: 160,
  label: 80,
  history: 20_000,
  reference: 4000,
  wrong: 400,
  cases: 12,
} as const

export type CaseForm = {
  key: string
  kind: Case['kind']
  label: string
  history: string
  reference: string
  wrong: string
}

export type ExerciseForm = {
  title: string
  objective: string
  instructions: string
  baseContent: string
  sectionTitle: string
  cases: CaseForm[]
}

export const emptyCase = (kind: Case['kind']): CaseForm => ({
  key: crypto.randomUUID(),
  kind,
  label: '',
  history: '',
  reference: '',
  wrong: '',
})

export const emptyExercise = (): ExerciseForm => ({
  title: '',
  objective: '',
  instructions: '',
  baseContent: '',
  sectionTitle: '',
  cases: [emptyCase('target'), emptyCase('control')],
})

const turnLine = /^(escola|ia)\s*:\s*(.+)$/i

export function parseHistory(value: string): Case['history'] | null {
  const turns: Case['history'] = []
  for (const line of value.split('\n').map((entry) => entry.trim())) {
    if (!line) continue
    const match = turnLine.exec(line)
    if (!match?.[2]) return null
    turns.push({ speaker: match[1]?.toLowerCase() === 'ia' ? 'ai' : 'lead', text: match[2] })
  }
  return turns.length > 0 && turns.at(-1)?.speaker === 'lead' ? turns : null
}

export const hasSection = (script: string, title: string): boolean =>
  script.split('\n').some((line) => /^#{1,6}\s+(.+?)\s*$/.exec(line)?.[1]?.trim() === title.trim())

export const caseField = (key: string, field: string) => `${key}.${field}`

export type ExerciseErrors = Record<string, string>

export function validateExercise(
  form: ExerciseForm,
): { input: CallExerciseInput; errors?: undefined } | { input?: undefined; errors: ExerciseErrors } {
  const errors: ExerciseErrors = {}
  const check = (name: string, value: string, max: number, required = true) => {
    if (required && !value.trim()) errors[name] = text.required
    else if (value.trim().length > max) errors[name] = interpolate(text.tooLong, { max })
  }
  for (const field of ['title', 'objective', 'instructions', 'baseContent'] as const)
    check(field, form[field], exerciseLimits[field])
  check('sectionTitle', form.sectionTitle, exerciseLimits.sectionTitle, false)
  const section = form.sectionTitle.trim()
  if (section && !errors.sectionTitle && !hasSection(form.baseContent, section))
    errors.sectionTitle = text.section
  const histories = form.cases.map((item) => parseHistory(item.history))
  form.cases.forEach((item, index) => {
    check(caseField(item.key, 'label'), item.label, exerciseLimits.label)
    check(caseField(item.key, 'reference'), item.reference, exerciseLimits.reference)
    if (item.kind === 'target') check(caseField(item.key, 'wrong'), item.wrong, exerciseLimits.wrong)
    if (!histories[index]) errors[caseField(item.key, 'history')] = text.history
  })
  if (!(['target', 'control'] as const).every((kind) => form.cases.some((item) => item.kind === kind)))
    errors.cases = text.cases
  if (Object.keys(errors).length > 0) return { errors }
  return {
    input: {
      title: form.title.trim(),
      objective: form.objective.trim(),
      instructions: form.instructions.trim(),
      baseContent: form.baseContent.trim(),
      sectionTitle: section || null,
      cases: form.cases.map((item, index) => ({
        id: `case-${index + 1}`,
        kind: item.kind,
        label: item.label.trim(),
        summary: item.label.trim(),
        wrong: item.kind === 'target' ? item.wrong.trim() : null,
        history: histories[index] ?? [],
        reference: item.reference.trim(),
      })),
    },
  }
}
