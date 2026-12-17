import { z } from 'zod'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const goalStatuses = ['drafting', 'to_approve', 'active', 'done', 'dropped'] as const
export type GoalStatus = (typeof goalStatuses)[number]

export const confidences = ['on_track', 'at_risk', 'off_track'] as const
export type Confidence = (typeof confidences)[number]
export const confidenceSchema = z.enum(confidences)

export const alertReasons = ['behind', 'owner_flagged', 'silent'] as const
export type AlertReason = (typeof alertReasons)[number]

export const alertStatuses = ['proposed', 'approved', 'dismissed'] as const
export type AlertStatus = (typeof alertStatuses)[number]

export const UPDATE_EVERY_DAYS = 14
export const PROPOSE_NEXT_WITHIN_DAYS = 30
export const SILENT_AFTER_ASKS = 2
export const EARLIEST_BEHIND = 0.25
export const BEHIND_PACE = 0.7

export const openCycleInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    startsOn: calendarDate,
    endsOn: calendarDate,
  })
  .refine((input) => input.endsOn > input.startsOn, { message: 'the cycle ends after it starts' })

export const goalTextSchema = z.object({
  title: z.string().trim().min(1).max(120),
  measure: z.string().trim().max(160),
  why: z.string().trim().max(400),
})
export type GoalText = z.infer<typeof goalTextSchema>

export const newGoalInputSchema = z.union([
  goalTextSchema.extend({ personId: z.uuid(), linkPlan: z.boolean().default(true) }),
  goalTextSchema.extend({ teamId: z.uuid() }),
])

export const finishInputSchema = z.object({ status: z.enum(['done', 'dropped']) })

export type GoalEvidence = {
  goalId: string
  kind: 'team' | 'person'
  cycleName: string
  endsOn: string
  title: string
  measure: string
  progress: number
  confidence: Confidence | null
  status: GoalStatus
  note: string | null
}

export const updateInputSchema = z.object({
  progress: z.number().int().min(0).max(100),
  confidence: confidenceSchema,
  comment: z.string().trim().max(500),
})
export type GoalUpdateInput = z.infer<typeof updateInputSchema>

export const decideInputSchema = z.object({
  decision: z.enum(['approve', 'dismiss']),
  message: z.string().trim().min(1).max(1200).optional(),
})

export type EvidenceRef = { label: string; at: string | null }

export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

const quarterStart = (year: number, quarter: number) =>
  `${year}-${String((quarter - 1) * 3 + 1).padStart(2, '0')}-01`

const ordinals = ['1º', '2º', '3º', '4º'] as const

export type CycleProposal = { name: string; startsOn: string; endsOn: string }

export function proposeCycle(today: string): CycleProposal {
  const year = Number(today.slice(0, 4))
  const quarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1
  const nextYear = quarter === 4 ? year + 1 : year
  const nextQuarter = quarter === 4 ? 1 : quarter + 1
  const currentEnd = addDays(quarterStart(nextYear, nextQuarter), -1)
  const upcoming = daysBetween(today, currentEnd) <= PROPOSE_NEXT_WITHIN_DAYS
  const [chosenYear, chosen] = upcoming ? [nextYear, nextQuarter] : [year, quarter]
  const startsOn = upcoming ? quarterStart(chosenYear, chosen) : today
  const followingYear = chosen === 4 ? chosenYear + 1 : chosenYear
  const following = chosen === 4 ? 1 : chosen + 1
  return {
    name: `Metas do ${ordinals[chosen - 1]} trimestre de ${chosenYear}`,
    startsOn,
    endsOn: addDays(quarterStart(followingYear, following), -1),
  }
}

export function elapsedShare(cycle: { startsOn: string; endsOn: string }, today: string): number {
  const total = daysBetween(cycle.startsOn, cycle.endsOn)
  if (total <= 0) return 1
  return Math.min(1, Math.max(0, daysBetween(cycle.startsOn, today) / total))
}

export function projectedProgress(progress: number, elapsed: number): number | null {
  if (elapsed < EARLIEST_BEHIND) return null
  return Math.min(100, Math.round(progress / elapsed))
}

export type PaceInput = {
  progress: number
  confidence: Confidence | null
  missedUpdates: number
}

export function alertReason(goal: PaceInput, elapsed: number): AlertReason | null {
  if (goal.confidence === 'off_track' || goal.confidence === 'at_risk') return 'owner_flagged'
  if (goal.missedUpdates >= SILENT_AFTER_ASKS) return 'silent'
  const projected = projectedProgress(goal.progress, elapsed)
  if (projected !== null && projected < BEHIND_PACE * 100) return 'behind'
  return null
}

const percent = (value: number) => `${Math.round(value)}%`

export function progressNote(previous: number | null, current: number, elapsed: number): string {
  const moved =
    previous === null
      ? `Primeira atualização: ${percent(current)}.`
      : previous === current
        ? `Ficou em ${percent(current)} desde a última atualização.`
        : `Foi de ${percent(previous)} para ${percent(current)} desde a última atualização.`
  const projected = projectedProgress(current, elapsed)
  if (projected === null) return `${moved} Ainda é cedo no ciclo para medir o ritmo.`
  return `${moved} ${percent(elapsed * 100)} do ciclo já foi, e no ritmo atual chega a cerca de ${percent(projected)} no fim.`
}

export type AlertFacts = {
  reason: AlertReason
  leaderName: string
  ownerName: string
  ownerIsLeader: boolean
  title: string
  progress: number
  elapsed: number
  url: string
}

export function alertWhy(facts: Omit<AlertFacts, 'leaderName' | 'url'>): string {
  const where = `Está em ${percent(facts.progress)}, e ${percent(facts.elapsed * 100)} do ciclo já foi.`
  if (facts.reason === 'owner_flagged')
    return `${facts.ownerIsLeader ? 'A liderança do time' : facts.ownerName} marcou a meta como em risco. ${where}`
  if (facts.reason === 'silent')
    return `${facts.ownerIsLeader ? 'A liderança do time' : facts.ownerName} não atualiza a meta há duas rodadas. ${where}`
  const projected = projectedProgress(facts.progress, facts.elapsed) ?? facts.progress
  return `${where} No ritmo atual, chega a cerca de ${percent(projected)} no fim.`
}

export function alertMessage(facts: AlertFacts): string {
  const action =
    facts.reason === 'silent'
      ? `Vale pedir a atualização${facts.ownerIsLeader ? '' : ` a ${facts.ownerName}`} e ver se a meta ainda faz sentido.`
      : 'Vale olhar na próxima 1:1 o que travou e se o alvo ou o caminho precisam mudar.'
  return `Oi, ${facts.leaderName}! A meta "${facts.title}" pede atenção. ${alertWhy(facts)} ${action} <${facts.url}|Abrir a meta na Colmeia>`
}

export function aiWrittenFields(written: GoalText | null, current: GoalText): (keyof GoalText)[] {
  if (!written) return []
  return (['title', 'measure', 'why'] as const).filter((field) => written[field] === current[field])
}

export const shortDate = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`
