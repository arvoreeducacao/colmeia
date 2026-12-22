import { interpolate, plural } from '../../i18n/format.js'
import type { FlowDefinition, FlowStep } from './api.js'
import { messages } from './messages.js'

const text = messages.steps.day

export function dayText(step: Pick<FlowStep, 'day' | 'until'>): string {
  const day = step.day
  const when =
    day === 0
      ? text.zero
      : day > 0
        ? interpolate(text.after, { count: day })
        : day === -1
          ? text.beforeOne
          : interpolate(text.before, { count: -day })
  if (!step.until) return when
  return interpolate(text.until, { when: when.charAt(0).toLowerCase() + when.slice(1) })
}

export function stepExtras(step: Pick<FlowStep, 'collects' | 'meetings'>): string[] {
  return [
    plural(step.collects.length, messages.steps.collects),
    plural(step.meetings.length, messages.steps.meetings),
  ].filter(Boolean)
}

export function newStepKey(steps: readonly Pick<FlowStep, 'key'>[]): string {
  const keys = new Set(steps.map((step) => step.key))
  let n = steps.length + 1
  while (keys.has(`step_${n}`)) n += 1
  return `step_${n}`
}

export function addStep(definition: FlowDefinition): FlowDefinition {
  const last = definition.steps.at(-1)
  const step: FlowStep = {
    key: newStepKey(definition.steps),
    name: messages.step.newName,
    detail: null,
    day: last?.day ?? 0,
    until: true,
    owner: 'people_team',
    action: null,
    prepares: null,
    approval: null,
    collects: [],
    meetings: [],
  }
  return { ...definition, steps: [...definition.steps, step] }
}

export function changeStep(
  definition: FlowDefinition,
  key: string,
  change: Partial<FlowStep>,
): FlowDefinition {
  return {
    ...definition,
    steps: definition.steps.map((step) => (step.key === key ? { ...step, ...change } : step)),
  }
}

export function removeStep(definition: FlowDefinition, key: string): FlowDefinition {
  return { ...definition, steps: definition.steps.filter((step) => step.key !== key) }
}

export type StepProblem = 'action' | 'day' | 'name'

export function problemsOf(step: FlowStep): StepProblem[] {
  const problems: StepProblem[] = []
  if (!step.name.trim()) problems.push('name')
  if (!Number.isInteger(step.day) || step.day < -120 || step.day > 365) problems.push('day')
  if (step.owner === 'agent' && !step.action) problems.push('action')
  return problems
}

export const definitionProblems = (definition: FlowDefinition) =>
  definition.steps.filter((step) => problemsOf(step).length > 0).map((step) => step.key)

const unsigned = (definition: FlowDefinition) => ({
  ...definition,
  documents: definition.documents.map(({ title, body }) => ({ title, body })),
})

export const sameDefinition = (a: FlowDefinition, b: FlowDefinition) =>
  JSON.stringify(unsigned(a)) === JSON.stringify(unsigned(b))

export type StepPhase = 'before' | 'day_zero' | 'after'

export const stepPhaseOf = (step: Pick<FlowStep, 'day'>): StepPhase =>
  step.day < 0 ? 'before' : step.day === 0 ? 'day_zero' : 'after'

const dayOrder = (step: Pick<FlowStep, 'day'>) =>
  Number.isNaN(step.day) ? Number.POSITIVE_INFINITY : step.day

export function stepPhases<T extends Pick<FlowStep, 'day'>>(
  steps: readonly T[],
): { phase: StepPhase; steps: T[] }[] {
  const sorted = [...steps].sort((a, b) => dayOrder(a) - dayOrder(b))
  return (['before', 'day_zero', 'after'] as const)
    .map((phase) => ({ phase, steps: sorted.filter((step) => stepPhaseOf(step) === phase) }))
    .filter((group) => group.steps.length > 0)
}

export function stepSummary(steps: readonly Pick<FlowStep, 'owner' | 'approval'>[]) {
  return {
    total: steps.length,
    agent: steps.filter((step) => step.owner === 'agent').length,
    approval: steps.filter((step) => step.approval !== null).length,
  }
}
