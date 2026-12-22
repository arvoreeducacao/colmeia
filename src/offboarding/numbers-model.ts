import { z } from 'zod'
import { MIN_GROUP_SIZE } from '../core/groups.js'
import type { DecidedBy } from './register-model.js'

export const periodSchema = z.string().regex(/^(19|20)\d{2}$/)
export type Period = z.infer<typeof periodSchema>

const cutSchema = z.object({
  rows: z.array(z.object({ name: z.string(), count: z.number() })),
  rest: z.number(),
})
export type Cut = z.infer<typeof cutSchema>

const reasonCutSchema = cutSchema.extend({ unnamed: z.number() })
export type ReasonCut = z.infer<typeof reasonCutSchema>

const reasonGroupSchema = z.object({
  of: z.enum(['person', 'company']),
  cut: reasonCutSchema.nullable(),
})
export type ReasonGroup = z.infer<typeof reasonGroupSchema>

export const exitCountsSchema = z.object({
  exits: z.number(),
  previous: z.number(),
  decided: z.object({ person: z.number(), company: z.number(), unknown: z.number() }).nullable(),
  talks: z.object({ recorded: z.number(), leftOut: z.number(), total: z.number() }),
  reasons: z.array(reasonGroupSchema),
})
export type ExitCounts = z.infer<typeof exitCountsSchema>

const areaCountSchema = z.object({
  id: z.string(),
  name: z.string(),
  exits: z.number(),
  previous: z.number().nullable(),
})
export type AreaCount = z.infer<typeof areaCountSchema>

export const exitNumbersSchema = z.object({
  minimum: z.number(),
  period: z.string(),
  years: z.array(z.string()),
  from: z.string(),
  to: z.string(),
  company: exitCountsSchema,
  areas: z.array(areaCountSchema),
  otherAreas: z.number(),
})
export type ExitNumbers = z.infer<typeof exitNumbersSchema>

export type TalkState = 'recorded' | 'left_out' | 'missing'

export type ExitFact = {
  area: string | null
  voluntary: boolean | null
  reason: string | null
  talk: TalkState | null
}

export type ReasonName = { decidedBy: DecidedBy; name: string; formerNames: readonly string[] }

export type Window = { from: string; to: string }

export function windowOf(period: Period, today: string): Window {
  const end = `${period}-12-31`
  return { from: `${period}-01-01`, to: end < today ? end : today }
}

export const yearBefore = (period: Period): Window => {
  const year = Number(period) - 1
  return { from: `${year}-01-01`, to: `${year}-12-31` }
}

export const isInside = (date: string | null, { from, to }: Window): date is string =>
  date !== null && date >= from && date <= to

export function yearsOf(dates: readonly (string | null)[], today: string): string[] {
  const current = Number(today.slice(0, 4))
  const past = dates.filter((date): date is string => date !== null && date <= today)
  const first = Math.min(current, ...past.map((date) => Number(date.slice(0, 4))))
  return Array.from({ length: current - first + 1 }, (_, index) => String(current - index))
}

const folded = (name: string) => name.trim().toLowerCase()

export function knownReasons(list: readonly ReasonName[]) {
  const names = new Map<string, string>()
  const keyOf = (decidedBy: DecidedBy, name: string) => `${decidedBy}:${folded(name)}`
  for (const { decidedBy, name, formerNames } of list)
    for (const former of formerNames) names.set(keyOf(decidedBy, former), name)
  for (const { decidedBy, name } of list) names.set(keyOf(decidedBy, name), name)
  return (decidedBy: DecidedBy, name: string) => names.get(keyOf(decidedBy, name))
}

type Group = { count: number }

export function safeGroups<T extends Group>(
  groups: readonly T[],
  neverShown: readonly Group[] = [],
  minimum = MIN_GROUP_SIZE,
): { shown: T[]; rest: number } {
  const shown = groups.filter((group) => group.count >= minimum).sort((a, b) => b.count - a.count)
  const hidden: Group[] = [...groups.filter((group) => group.count < minimum), ...neverShown].filter(
    (group) => group.count > 0,
  )
  const sum = () => hidden.reduce((total, group) => total + group.count, 0)
  while (hidden.length > 0 && (hidden.length < 2 || sum() < minimum)) {
    const smallest = shown.pop()
    if (!smallest) break
    hidden.push(smallest)
  }
  return { shown, rest: sum() }
}

function groupsOf(names: readonly string[]): { name: string; count: number }[] {
  const groups = new Map<string, { name: string; count: number }>()
  for (const name of names) {
    const group = groups.get(folded(name))
    if (group) group.count += 1
    else groups.set(folded(name), { name, count: 1 })
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export function reasonsOf(reasons: readonly (string | null)[]): ReasonCut | null {
  if (reasons.length < MIN_GROUP_SIZE) return null
  const names = reasons.filter((reason) => reason !== null)
  const unnamed = reasons.length - names.length
  const { shown, rest } = safeGroups(groupsOf(names))
  return rest > 0 && rest < MIN_GROUP_SIZE
    ? { rows: [], rest: reasons.length, unnamed: 0 }
    : { rows: shown, rest, unnamed }
}

export function countExits(facts: readonly ExitFact[], previous: number): ExitCounts {
  const person = facts.filter((fact) => fact.voluntary === true)
  const company = facts.filter((fact) => fact.voluntary === false)
  const talks = person.flatMap(({ talk }) => (talk ? [talk] : []))
  const splits = facts.length >= MIN_GROUP_SIZE
  const reasons = (side: readonly ExitFact[]) => reasonsOf(side.map((fact) => fact.reason))
  return {
    exits: facts.length,
    previous,
    decided: splits
      ? {
          person: person.length,
          company: company.length,
          unknown: facts.length - person.length - company.length,
        }
      : null,
    talks: {
      recorded: talks.filter((talk) => talk === 'recorded').length,
      leftOut: talks.filter((talk) => talk === 'left_out').length,
      total: talks.length,
    },
    reasons: splits
      ? [
          { of: 'person', cut: reasons(person) },
          { of: 'company', cut: reasons(company) },
        ]
      : [],
  }
}

type Labels = ReadonlyMap<string, string>

function shownAreas(exits: readonly (string | null)[], labels: Labels) {
  const groups = [...labels]
    .map(([id, name]) => ({ id, name, count: exits.filter((area) => area === id).length }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  const loose = exits.filter((area) => area === null || !labels.has(area)).length
  const { shown, rest } = safeGroups(groups, [{ count: loose }])
  return { shown, rest: shown.length > 0 ? rest : 0, groups }
}

export function areasOf(
  exits: readonly (string | null)[],
  previous: readonly (string | null)[],
  labels: Labels,
): Pick<ExitNumbers, 'areas' | 'otherAreas'> {
  const now = shownAreas(exits, labels)
  const before = shownAreas(previous, labels)
  const previousOf = (id: string) =>
    before.shown.find((area) => area.id === id)?.count ??
    (before.groups.find((area) => area.id === id)?.count === 0 ? 0 : null)
  return {
    areas: now.shown.map(({ id, name, count }) => ({ id, name, exits: count, previous: previousOf(id) })),
    otherAreas: now.rest,
  }
}
