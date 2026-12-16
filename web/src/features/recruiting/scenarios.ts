import { interpolate } from '../../i18n/format.js'
import {
  type ScenarioInput,
  type scenarioDifficulties,
  type scenarioKinds,
  scenarioLimits,
} from './api/schemas.js'
import { messages } from './messages.js'

const errors = messages.scenarios.form.errors

export type ScenarioForm = {
  title: string
  kind: (typeof scenarioKinds)[number]
  difficulty: (typeof scenarioDifficulties)[number]
  personaName: string
  personaRole: string
  schoolName: string
  greeting: string
  manner: string
  facts: string
  objections: string
  acceptance: string
  briefing: string
  objective: string
  scorecard: string
  evalPrompt: string
  estimatedMinutes: string
}

export type ScenarioField = keyof ScenarioForm
export type ScenarioErrors = Partial<Record<ScenarioField, string>>

export const emptyScenarioForm: ScenarioForm = {
  title: '',
  kind: 'cold_call',
  difficulty: 'medium',
  personaName: '',
  personaRole: '',
  schoolName: '',
  greeting: '',
  manner: '',
  facts: '',
  objections: '',
  acceptance: '',
  briefing: '',
  objective: '',
  scorecard: '',
  evalPrompt: '',
  estimatedMinutes: '5',
}

export const textLimits = {
  title: 160,
  personaName: 120,
  personaRole: 120,
  schoolName: 160,
  greeting: 300,
  manner: 1000,
  acceptance: 1000,
  objective: 600,
  evalPrompt: 4000,
} as const

export const lineLimits = {
  facts: { lines: scenarioLimits.lines.facts, length: 400, required: false },
  objections: { lines: scenarioLimits.lines.objections, length: 400, required: false },
  briefing: { lines: scenarioLimits.lines.briefing, length: 600, required: true },
  scorecard: { lines: scenarioLimits.lines.scorecard, length: 400, required: true },
} as const

const optionalText = new Set<ScenarioField>(['greeting', 'evalPrompt'])

export const splitLines = (value: string) =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

export function validateScenario(
  form: ScenarioForm,
): { input: ScenarioInput; errors?: undefined } | { input?: undefined; errors: ScenarioErrors } {
  const found: ScenarioErrors = {}
  for (const [field, max] of Object.entries(textLimits) as [keyof typeof textLimits, number][]) {
    const value = form[field].trim()
    if (!value && !optionalText.has(field)) found[field] = errors.required
    else if (value.length > max) found[field] = interpolate(errors.tooLong, { max })
  }
  for (const [field, limit] of Object.entries(lineLimits) as [
    keyof typeof lineLimits,
    (typeof lineLimits)[keyof typeof lineLimits],
  ][]) {
    const lines = splitLines(form[field])
    if (lines.length === 0 && limit.required) found[field] = errors.required
    else if (lines.length > limit.lines) found[field] = interpolate(errors.tooManyLines, { max: limit.lines })
    else if (lines.some((line) => line.length > limit.length))
      found[field] = interpolate(errors.lineTooLong, { max: limit.length })
  }
  const minutes = Number(form.estimatedMinutes.trim())
  const { min, max } = scenarioLimits.minutes
  if (!/^\d+$/.test(form.estimatedMinutes.trim()) || minutes < min || minutes > max) {
    found.estimatedMinutes = interpolate(errors.minutes, { min, max })
  }
  if (Object.keys(found).length > 0) return { errors: found }
  const greeting = form.greeting.trim()
  return {
    input: {
      title: form.title.trim(),
      kind: form.kind,
      difficulty: form.difficulty,
      personaName: form.personaName.trim(),
      personaRole: form.personaRole.trim(),
      schoolName: form.schoolName.trim(),
      persona: {
        ...(greeting ? { greeting } : {}),
        manner: form.manner.trim(),
        facts: splitLines(form.facts),
        objections: splitLines(form.objections),
        acceptance: form.acceptance.trim(),
      },
      briefing: splitLines(form.briefing),
      objective: form.objective.trim(),
      scorecard: splitLines(form.scorecard),
      evalPrompt: form.evalPrompt.trim() || null,
      voiceId: null,
      estimatedMinutes: minutes,
    },
  }
}
