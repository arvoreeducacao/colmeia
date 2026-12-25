import { z } from 'zod'
import type { Person, Position, Seniority, Team } from '../core/types.js'
import type { RequestSource } from '../flows/model.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const PROMOTION_PREFIX = 'position_change:'

export const placeSchema = z.object({
  positionId: z.uuid().nullable(),
  teamId: z.uuid().nullable(),
  leaderId: z.uuid().nullable(),
  seniorityId: z.uuid().nullable().optional(),
})
export type Place = z.infer<typeof placeSchema>

export const proposalOutputSchema = z.object({
  from: placeSchema,
  to: placeSchema,
  effectiveDate: calendarDate,
  payChange: z.boolean(),
  summary: z.string(),
  history: z.array(z.object({ date: calendarDate, text: z.string() })),
  approvedBy: z.uuid().nullable(),
})
export type ProposalOutput = z.infer<typeof proposalOutputSchema>

export const proposalPatchSchema = z
  .object({
    positionId: z.uuid().nullable(),
    teamId: z.uuid().nullable(),
    leaderId: z.uuid().nullable(),
    seniorityId: z.uuid().nullable(),
    effectiveDate: calendarDate,
    payChange: z.boolean(),
  })
  .partial()
  .strict()
export type ProposalPatch = z.infer<typeof proposalPatchSchema>

export const applyOutputSchema = z.object({ appliedOn: calendarDate, changed: z.array(z.string()) })

export const salarySchema = z.object({ salary: z.string().trim().min(1).max(40) })

export const shortDate = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`

export function firstOfNextMonth(today: string): string {
  const [year, month] = today.split('-').map(Number) as [number, number]
  const next = new Date(Date.UTC(year, month, 1))
  return next.toISOString().slice(0, 10)
}

export function placeOf(person: Pick<Person, 'positionId' | 'teamId' | 'leaderId' | 'seniorityId'>): Place {
  return {
    positionId: person.positionId,
    teamId: person.teamId,
    leaderId: person.leaderId,
    seniorityId: person.seniorityId ?? null,
  }
}

const seniorityMoved = (from: Place, to: Place) =>
  to.seniorityId !== undefined && (from.seniorityId ?? null) !== to.seniorityId

export function placeAfter(current: Place, { from, to }: Pick<ProposalOutput, 'from' | 'to'>): Place {
  return {
    positionId: from.positionId === to.positionId ? current.positionId : to.positionId,
    teamId: from.teamId === to.teamId ? current.teamId : to.teamId,
    leaderId: from.leaderId === to.leaderId ? current.leaderId : to.leaderId,
    seniorityId: seniorityMoved(from, to) ? to.seniorityId : current.seniorityId,
  }
}

export type Names = {
  positions: readonly Position[]
  seniorities: readonly Seniority[]
  teams: readonly Team[]
  people: readonly Pick<Person, 'id' | 'name' | 'preferredName' | 'status'>[]
}

const positionName = (names: Names, id: string | null) => {
  const position = names.positions.find((item) => item.id === id)
  if (!position) return 'sem cargo'
  return position.level ? `${position.title} (${position.level})` : position.title
}
const seniorityName = (names: Names, id: string | null | undefined) =>
  names.seniorities.find((item) => item.id === id)?.name ?? 'sem senioridade'
const teamName = (names: Names, id: string | null) =>
  names.teams.find((item) => item.id === id)?.name ?? 'sem time'
const personName = (names: Names, id: string | null) => {
  const person = names.people.find((item) => item.id === id)
  return person ? (person.preferredName ?? person.name) : 'sem liderança'
}

export type PlaceNames = {
  position: string | null
  seniority: string | null
  team: string | null
  leader: string | null
}

export type PersonRef = { id: string; name: string }

export type PromotionDetails = {
  requestId: string
  person: PersonRef & { startDate: string | null }
  ask: { by: PersonRef | null; at: string; source: RequestSource; text: string }
  from: Place
  to: Place | null
  fromNames: PlaceNames
  toNames: PlaceNames | null
  changes: string[]
  effectiveDate: string | null
  payChange: boolean
  summary: string | null
  history: { date: string; text: string }[]
  adjustment: string | null
  approvedBy: PersonRef | null
  leadership: PersonRef | null
  leadershipDecision: 'own' | 'instead' | 'none'
  canCorrect: boolean
  status: 'proposal' | 'leadership' | 'approved' | 'applied' | 'done' | 'cancelled' | 'failed'
}

export type PayView = { current: string | null; band: { low: string; high: string; people: number } | null }

export function placeNames(place: Place, names: Names): PlaceNames {
  const position = names.positions.find((item) => item.id === place.positionId)
  const leader = names.people.find((item) => item.id === place.leaderId)
  return {
    position: position?.title ?? null,
    seniority:
      names.seniorities.find((item) => item.id === place.seniorityId)?.name ?? position?.level ?? null,
    team: names.teams.find((item) => item.id === place.teamId)?.name ?? null,
    leader: leader ? (leader.preferredName ?? leader.name) : null,
  }
}

export function changes(from: Place, to: Place, names: Names): { key: keyof Place; text: string }[] {
  const lines: { key: keyof Place; text: string }[] = []
  if (from.positionId !== to.positionId)
    lines.push({
      key: 'positionId',
      text: `Cargo: ${positionName(names, from.positionId)} para ${positionName(names, to.positionId)}`,
    })
  if (seniorityMoved(from, to))
    lines.push({
      key: 'seniorityId',
      text: `Senioridade: ${seniorityName(names, from.seniorityId)} para ${seniorityName(names, to.seniorityId)}`,
    })
  if (from.teamId !== to.teamId)
    lines.push({
      key: 'teamId',
      text: `Time: ${teamName(names, from.teamId)} para ${teamName(names, to.teamId)}`,
    })
  if (from.leaderId !== to.leaderId)
    lines.push({
      key: 'leaderId',
      text: `Liderança: ${personName(names, from.leaderId)} para ${personName(names, to.leaderId)}`,
    })
  return lines
}

export function describePlace(place: Place, names: Names): string {
  return [
    `Cargo: ${positionName(names, place.positionId)}`,
    ...(place.seniorityId ? [`Senioridade: ${seniorityName(names, place.seniorityId)}`] : []),
    `Time: ${teamName(names, place.teamId)}`,
    `Liderança: ${personName(names, place.leaderId)}`,
  ].join('; ')
}

export function proposalNote(output: ProposalOutput, names: Names): string {
  const moves = changes(output.from, output.to, names).map((line) => line.text)
  return [
    moves.length ? moves.join(' · ') : 'Cargo, time e liderança continuam',
    ...(output.from.positionId !== output.to.positionId &&
    output.to.seniorityId &&
    !seniorityMoved(output.from, output.to)
      ? [`a senioridade continua ${seniorityName(names, output.to.seniorityId)}`]
      : []),
    `a partir de ${shortDate(output.effectiveDate)}`,
    output.payChange ? 'com mudança de salário, que o DP lança no dia' : 'sem mudança de salário',
  ].join(', ')
}

export function parseSalary(text: string): string | null {
  const match = /(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/.exec(text.replace(/\s/g, ''))
  if (!match) return null
  const value = Number(`${(match[1] as string).replace(/\./g, '')}.${(match[2] ?? '0').padEnd(2, '0')}`)
  if (!Number.isFinite(value) || value < 100 || value >= 10_000_000) return null
  return value.toFixed(2)
}

export function salaryText(value: string): string {
  const amount = Number(value)
  if (!/^\d+(\.\d{1,2})?$/.test(value) || !Number.isFinite(amount)) return value
  return `R$ ${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)}`
}

export function withoutPay(text: string): string {
  return text
    .replace(/R\$\s?[\d.,]+(\s?mil)?/gi, '[valor]')
    .replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?\b/g, '[valor]')
    .replace(/\b\d+(?:,\d+)?\s?(?:mil|k)\b/gi, '[valor]')
}
