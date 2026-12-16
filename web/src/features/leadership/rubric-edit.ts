import { interpolate, normalize } from '../../i18n/format.js'
import type { RubricCriterion, RubricDefinition, RubricPartKey } from './api.js'
import { messages } from './messages.js'

export const partKeys: readonly RubricPartKey[] = ['one_on_one', 'results_meeting', 'feedback']

const keyPattern = /^[a-z][a-z0-9_]{0,39}$/

export function keyFor(name: string, taken: readonly string[]): string {
  const base =
    normalize(name)
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^[^a-z]+/, '')
      .replace(/_+$/, '')
      .slice(0, 32) || 'point'
  let key = keyPattern.test(base) ? base : 'point'
  let n = 2
  while (taken.includes(key)) {
    key = `${base.slice(0, 30)}_${n}`
    n += 1
  }
  return key
}

export const weightSum = (criteria: readonly RubricCriterion[]) =>
  criteria.reduce((sum, criterion) => sum + (Number.isFinite(criterion.weight) ? criterion.weight : 0), 0)

export function changeCriterion(
  definition: RubricDefinition,
  part: RubricPartKey,
  index: number,
  change: Partial<RubricCriterion>,
): RubricDefinition {
  const criteria = definition.parts[part].criteria.map((criterion, at) =>
    at === index ? { ...criterion, ...change } : criterion,
  )
  return { ...definition, parts: { ...definition.parts, [part]: { ...definition.parts[part], criteria } } }
}

export function addCriterion(
  definition: RubricDefinition,
  part: RubricPartKey,
  name: string,
): RubricDefinition {
  const current = definition.parts[part].criteria
  const key = keyFor(
    name,
    current.map((criterion) => criterion.key),
  )
  const criteria = [...current, { key, name, detail: '', weight: Math.max(1, 100 - weightSum(current)) }]
  return { ...definition, parts: { ...definition.parts, [part]: { ...definition.parts[part], criteria } } }
}

export function removeCriterion(
  definition: RubricDefinition,
  part: RubricPartKey,
  index: number,
): RubricDefinition {
  const criteria = definition.parts[part].criteria.filter((_, at) => at !== index)
  return { ...definition, parts: { ...definition.parts, [part]: { ...definition.parts[part], criteria } } }
}

export function changeMinimum(
  definition: RubricDefinition,
  change: Partial<RubricDefinition['minimum']>,
): RubricDefinition {
  return { ...definition, minimum: { ...definition.minimum, ...change } }
}

const validDays = (days: number) => Number.isInteger(days) && days >= 7 && days <= 90

export function rubricProblems(definition: RubricDefinition): string[] {
  const p = messages.rubric.problems
  const problems: string[] = []
  for (const part of partKeys) {
    const { criteria } = definition.parts[part]
    const name = messages.parts[part]
    if (criteria.length < 1 || criteria.length > 8) problems.push(interpolate(p.count, { part: name }))
    if (criteria.some((criterion) => !criterion.name.trim()))
      problems.push(interpolate(p.empty, { part: name }))
    if (weightSum(criteria) !== 100 || criteria.some((criterion) => criterion.weight < 1))
      problems.push(interpolate(p.weights, { part: name }))
  }
  if (!validDays(definition.minimum.oneOnOneEveryDays) || !validDays(definition.minimum.noConversationDays)) {
    problems.push(p.days)
  }
  return problems
}

export const sameRubric = (a: RubricDefinition, b: RubricDefinition) =>
  JSON.stringify(a) === JSON.stringify(b)
