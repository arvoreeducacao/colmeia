import { z } from 'zod'
import { MIN_GROUP_SIZE } from '../core/groups.js'
import { addDays } from '../insights/model.js'
import type { DecidedBy } from './register-model.js'

export const LAST_12_MONTHS = 'last_12_months'
export const periodSchema = z.union([z.literal(LAST_12_MONTHS), z.string().regex(/^(19|20)\d{2}$/)])
export type Period = z.infer<typeof periodSchema>

const cutSchema = z.object({
  rows: z.array(z.object({ name: z.string(), count: z.number() })),
  rest: z.number(),
})
export type Cut = z.infer<typeof cutSchema>

const reasonCutSchema = cutSchema.extend({ unnamed: z.number() })
export type ReasonCut = z.infer<typeof reasonCutSchema>

const reasonGroupSchema = z.object({
  of: z.enum(['person', 'company', 'all']),
  cut: reasonCutSchema.nullable(),
})
export type ReasonGroup = z.infer<typeof reasonGroupSchema>

export const exitCountsSchema = z.object({
  exits: z.number(),
  previous: z.number().nullable(),
  decided: z.object({ person: z.number(), company: z.number(), unknown: z.number() }).nullable(),
  talks: z.object({ recorded: z.number(), leftOut: z.number(), total: z.number() }).nullable(),
  reasons: z.array(reasonGroupSchema),
})
export type ExitCounts = z.infer<typeof exitCountsSchema>

export const exitNumbersSchema = z.object({
  minimum: z.number(),
  period: z.string(),
  years: z.array(z.string()),
  from: z.string(),
  to: z.string(),
  company: exitCountsSchema,
  areas: z.array(exitCountsSchema.extend({ id: z.string(), name: z.string() })),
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

function yearBefore(date: string): string {
  const moved = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`
  return moved.endsWith('-02-29') ? moved.replace('-02-29', '-02-28') : moved
}

export function windowOf(period: Period, today: string): Window {
  if (period === LAST_12_MONTHS) return { from: addDays(yearBefore(today), 1), to: today }
  const end = `${period}-12-31`
  return { from: `${period}-01-01`, to: end < today ? end : today }
}

export const sameWindowBefore = ({ from, to }: Window): Window => ({
  from: yearBefore(from),
  to: yearBefore(to),
})

export const isInside = (date: string | null, { from, to }: Window): date is string =>
  date !== null && date >= from && date <= to

export function yearsOf(dates: readonly (string | null)[], today: string): string[] {
  const current = Number(today.slice(0, 4))
  const past = dates.filter((date): date is string => date !== null && date <= today)
  const first = Math.min(current, ...past.map((date) => Number(date.slice(0, 4))))
  return Array.from({ length: current - first + 1 }, (_, index) => String(current - index))
}

const folded = (name: string) => name.trim().toLowerCase()

export function currentReasonNames(list: readonly ReasonName[]) {
  const names = new Map<string, string>()
  const keyOf = (decidedBy: DecidedBy, name: string) => `${decidedBy}:${folded(name)}`
  for (const { decidedBy, name, formerNames } of list)
    for (const former of formerNames) names.set(keyOf(decidedBy, former), name)
  for (const { decidedBy, name } of list) names.set(keyOf(decidedBy, name), name)
  return (decidedBy: DecidedBy, name: string) => names.get(keyOf(decidedBy, name)) ?? name.trim()
}

export function cutOf(names: readonly string[], minimum = MIN_GROUP_SIZE): Cut {
  const groups = new Map<string, { name: string; count: number }>()
  for (const name of names) {
    const group = groups.get(folded(name))
    if (group) group.count += 1
    else groups.set(folded(name), { name, count: 1 })
  }
  const rows = [...groups.values()]
    .filter((group) => group.count >= minimum)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'))
  let rest = names.length - rows.reduce((sum, row) => sum + row.count, 0)
  while (rest > 0 && rest < minimum && rows.length > 0) rest += rows.pop()?.count ?? 0
  return { rows, rest }
}

const isShown = (count: number) => count === 0 || count >= MIN_GROUP_SIZE

function reasonsOf(facts: readonly ExitFact[]): ReasonCut | null {
  if (facts.length < MIN_GROUP_SIZE) return null
  const names = facts.flatMap(({ reason }) => (reason ? [reason] : []))
  return { ...cutOf(names), unnamed: facts.length - names.length }
}

export function countExits(
  facts: readonly ExitFact[],
  previous: number,
  scope: 'company' | 'area',
): ExitCounts {
  const person = facts.filter((fact) => fact.voluntary === true)
  const company = facts.filter((fact) => fact.voluntary === false)
  const talks = person.flatMap(({ talk }) => (talk ? [talk] : []))
  const splits =
    facts.length >= MIN_GROUP_SIZE &&
    (scope === 'company' || (isShown(person.length) && isShown(company.length)))
  return {
    exits: facts.length,
    previous: scope === 'company' || isShown(previous) ? previous : null,
    decided: splits
      ? {
          person: person.length,
          company: company.length,
          unknown: facts.length - person.length - company.length,
        }
      : null,
    talks:
      scope === 'company' || (splits && isShown(talks.length))
        ? {
            recorded: talks.filter((talk) => talk === 'recorded').length,
            leftOut: talks.filter((talk) => talk === 'left_out').length,
            total: talks.length,
          }
        : null,
    reasons: splits
      ? [
          { of: 'person', cut: reasonsOf(person) },
          { of: 'company', cut: reasonsOf(company) },
        ]
      : facts.length >= MIN_GROUP_SIZE
        ? [{ of: 'all', cut: reasonsOf(facts) }]
        : [],
  }
}

export function areasOf(
  facts: readonly ExitFact[],
  previous: readonly (string | null)[],
  labels: ReadonlyMap<string, string>,
): Pick<ExitNumbers, 'areas' | 'otherAreas'> {
  const shown = [...labels]
    .map(([id, name]) => ({ id, name, own: facts.filter((fact) => fact.area === id) }))
    .filter(({ own }) => own.length >= MIN_GROUP_SIZE)
    .map(({ id, name, own }) => ({
      id,
      name,
      ...countExits(own, previous.filter((area) => area === id).length, 'area'),
    }))
    .sort((a, b) => b.exits - a.exits || a.name.localeCompare(b.name, 'pt-BR'))
  let otherAreas = facts.length - shown.reduce((sum, area) => sum + area.exits, 0)
  while (otherAreas > 0 && otherAreas < MIN_GROUP_SIZE && shown.length > 0)
    otherAreas += shown.pop()?.exits ?? 0
  return { areas: shown, otherAreas }
}
