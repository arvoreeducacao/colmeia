import { z } from 'zod'

export const recurrenceMonths = [0, 1, 3, 6, 12] as const
export const maxEmailsPerPerson = 6

const weekday = z.number().int().min(0).max(6)

export const planSchema = z
  .object({
    emailsPerPerson: z.number().int().min(1).max(maxEmailsPerPerson),
    gapDays: z.number().int().min(1).max(90),
    windowDays: z.number().int().min(1).max(90),
    sendDays: z.array(weekday).min(1).max(7),
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(1).max(24),
    repeatAfterDays: z.number().int().min(0).max(365),
    everyMonths: z.union(recurrenceMonths.map((months) => z.literal(months))),
  })
  .partial()

export type PlanInput = z.infer<typeof planSchema>

export type CampaignPlan = {
  emailsPerPerson: number
  gapDays: number
  windowDays: number
  sendDays: number[]
  startHour: number
  endHour: number
  repeatAfterDays: number
  everyMonths: (typeof recurrenceMonths)[number]
}

export const defaultPlan: CampaignPlan = {
  emailsPerPerson: 1,
  gapDays: 14,
  windowDays: 10,
  sendDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  repeatAfterDays: 30,
  everyMonths: 0,
}

const dayMs = 24 * 60 * 60 * 1000

export function roundDays(plan: CampaignPlan): number {
  return plan.windowDays + (plan.emailsPerPerson - 1) * plan.gapDays
}

export function planProblem(plan: CampaignPlan): 'hours' | 'overlap' | null {
  if (plan.endHour <= plan.startHour) return 'hours'
  if (plan.everyMonths > 0 && roundDays(plan) > plan.everyMonths * 28) return 'overlap'
  return null
}

export function resolvePlan(input: PlanInput | undefined): CampaignPlan {
  const plan = { ...defaultPlan, ...input }
  return { ...plan, sendDays: [...new Set(plan.sendDays)].sort((a, b) => a - b) }
}

export function addMonths(from: Date, months: number): Date {
  const next = new Date(from.getTime())
  next.setUTCMonth(next.getUTCMonth() + months)
  return next
}

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * dayMs)
}
