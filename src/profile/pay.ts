import { z } from 'zod'
import type { Person, TimelineEvent, Viewer } from '../core/types.js'
import type { RecordResult } from './education.js'
import { profilePurpose } from './fields.js'
import type { ProfileSource } from './source.js'

const calendarDate = z.iso.date()
const amountSchema = z.string().regex(/^[1-9]\d{2,6}\.\d{2}$/)

export const salaryReasons = ['hired', 'promotion', 'merit', 'adjustment', 'other'] as const
export type SalaryReason = (typeof salaryReasons)[number]

export const maxSalaryEntries = 100
const firstEntryId = '00000000-0000-4000-8000-000000000001'

export const salaryInputSchema = z.object({
  effectiveDate: calendarDate,
  amount: amountSchema,
  reason: z.enum(salaryReasons),
})
export type SalaryInput = z.infer<typeof salaryInputSchema>

const salaryEntrySchema = z.object({
  id: z.uuid(),
  effectiveDate: calendarDate.nullable(),
  amount: amountSchema,
  reason: z.enum(salaryReasons).nullable(),
})
export type SalaryEntry = z.infer<typeof salaryEntrySchema>

const storedSchema = z.array(salaryEntrySchema)

export const payViewSchema = z.object({
  canRecord: z.boolean(),
  latestDate: calendarDate,
  current: z.object({ amount: z.string(), effectiveDate: calendarDate.nullable() }).nullable(),
  entries: z.array(salaryEntrySchema.extend({ change: z.number().nullable() })),
})
export type PayView = z.infer<typeof payViewSchema>

export function parseSalaryHistory(value: string | null): SalaryEntry[] {
  return value ? storedSchema.parse(JSON.parse(value)) : []
}

export function sortSalaryHistory(entries: readonly SalaryEntry[]): SalaryEntry[] {
  return [...entries].sort((a, b) => (b.effectiveDate ?? '').localeCompare(a.effectiveDate ?? ''))
}

export function salaryChange(amount: string, previous: string | undefined): number | null {
  if (!previous) return null
  return Math.round(((Number(amount) - Number(previous)) / Number(previous)) * 1000) / 10
}

export const canRecordSalary = (viewer: Viewer, personId: string) =>
  viewer.roles.includes('payroll') && viewer.personId !== personId

export const latestSalaryDate = (person: Pick<Person, 'startDate'>, today: string) =>
  person.startDate && person.startDate > today ? person.startDate : today

export function historyBefore(
  salary: string | null,
  events: readonly Pick<TimelineEvent, 'type' | 'occurredAt'>[],
): SalaryEntry[] {
  const amount = amountSchema.safeParse(salary)
  if (!amount.success) return []
  const recordedOn = events
    .filter((event) => event.type === 'salary_changed')
    .map((event) => event.occurredAt.slice(0, 10))
    .sort()
    .at(-1)
  return [
    {
      id: firstEntryId,
      effectiveDate: recordedOn ?? null,
      amount: amount.data,
      reason: recordedOn ? 'promotion' : null,
    },
  ]
}

async function knownBefore(source: ProfileSource, viewer: Viewer, personId: string): Promise<SalaryEntry[]> {
  const [salary, events] = await Promise.all([
    source.readField(viewer, personId, 'salary', profilePurpose),
    source.listEvents(viewer, personId),
  ])
  return historyBefore(salary, events)
}

export async function loadPay(input: {
  source: ProfileSource
  viewer: Viewer
  person: Person
  today: string
}): Promise<PayView> {
  const { source, viewer, person, today } = input
  const stored = parseSalaryHistory(
    await source.readField(viewer, person.id, 'salary_history', profilePurpose),
  )
  const sorted = sortSalaryHistory(stored.length > 0 ? stored : await knownBefore(source, viewer, person.id))
  const latest = sorted[0]
  return {
    canRecord: canRecordSalary(viewer, person.id),
    latestDate: latestSalaryDate(person, today),
    current: latest ? { amount: latest.amount, effectiveDate: latest.effectiveDate } : null,
    entries: sorted.map((entry, index) => ({
      ...entry,
      change: salaryChange(entry.amount, sorted[index + 1]?.amount),
    })),
  }
}

export async function recordSalary(
  source: ProfileSource,
  viewer: Viewer,
  personId: string,
  input: SalaryInput,
  onSameDate: 'refuse' | 'replace' = 'refuse',
): Promise<RecordResult<SalaryEntry[]>> {
  const before = await knownBefore(source, viewer, personId)
  const outcome: { refused: 'same_date' | 'too_many' | null } = { refused: null }
  const stored = await source.reviseField(viewer, personId, 'salary_history', profilePurpose, (current) => {
    const known = parseSalaryHistory(current)
    const entries = known.length > 0 ? known : before
    const clash = entries.some((entry) => entry.effectiveDate === input.effectiveDate)
    if (clash && onSameDate === 'refuse') {
      outcome.refused = 'same_date'
      return current
    }
    const kept = entries.filter((entry) => entry.effectiveDate !== input.effectiveDate)
    if (kept.length >= maxSalaryEntries) {
      outcome.refused = 'too_many'
      return current
    }
    return JSON.stringify([...kept, { ...input, id: globalThis.crypto.randomUUID() }])
  })
  if (outcome.refused) return { status: outcome.refused }
  return { status: 'ok', value: await settle(source, personId, stored) }
}

export async function removeSalary(
  source: ProfileSource,
  viewer: Viewer,
  personId: string,
  entryId: string,
): Promise<RecordResult<SalaryEntry[]>> {
  const before = await knownBefore(source, viewer, personId)
  const outcome = { found: false }
  const stored = await source.reviseField(viewer, personId, 'salary_history', profilePurpose, (current) => {
    const known = parseSalaryHistory(current)
    const entries = known.length > 0 ? known : before
    const kept = entries.filter((entry) => entry.id !== entryId)
    outcome.found = kept.length < entries.length
    if (!outcome.found) return current
    return kept.length > 0 ? JSON.stringify(kept) : null
  })
  if (!outcome.found) return { status: 'not_found' }
  return { status: 'ok', value: await settle(source, personId, stored) }
}

async function settle(
  source: ProfileSource,
  personId: string,
  stored: string | null,
): Promise<SalaryEntry[]> {
  const entries = sortSalaryHistory(parseSalaryHistory(stored))
  await source.writeField(personId, 'salary', entries[0]?.amount ?? null)
  return entries
}
