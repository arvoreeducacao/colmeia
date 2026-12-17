import { z } from 'zod'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const keySchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)

export const actionKinds = ['track', 'mentoring', 'project', 'practice'] as const
export type ActionKind = (typeof actionKinds)[number]
export const actionKindSchema = z.enum(actionKinds)

export const planStatuses = ['drafting', 'to_approve', 'active', 'closed'] as const
export type PlanStatus = (typeof planStatuses)[number]

export const planSources = ['review', 'request'] as const
export type PlanSource = (typeof planSources)[number]

export const actionSchema = z.object({
  key: keySchema,
  kind: actionKindSchema,
  title: z.string().trim().min(1).max(120),
  detail: z.string().trim().max(300),
  dueOn: calendarDate,
  trackId: z.string().trim().min(1).max(80).nullable(),
  mentorId: z.uuid().nullable(),
  doneAt: z.string().nullable(),
})
export type PlanAction = z.infer<typeof actionSchema>

export const goalSchema = z.object({
  key: keySchema,
  title: z.string().trim().min(1).max(100),
  why: z.string().trim().max(400),
  actions: z.array(actionSchema).min(1).max(4),
})
export type PlanGoal = z.infer<typeof goalSchema>

export const contentSchema = z
  .object({ goals: z.array(goalSchema).min(1).max(3) })
  .superRefine((content, ctx) => {
    const goalKeys = content.goals.map((goal) => goal.key)
    if (new Set(goalKeys).size !== goalKeys.length)
      ctx.addIssue({ code: 'custom', path: ['goals'], message: 'goal keys must be unique' })
    const actionKeys = content.goals.flatMap((goal) => goal.actions.map((action) => action.key))
    if (new Set(actionKeys).size !== actionKeys.length)
      ctx.addIssue({ code: 'custom', path: ['goals'], message: 'action keys must be unique' })
  })
export type PlanContent = z.infer<typeof contentSchema>

export const requestInputSchema = z.object({ personId: z.uuid() })
export const actionDoneInputSchema = z.object({ done: z.boolean() })

export type EvidenceRef = { label: string; at: string | null }

export type PlanDraft = {
  goals: { key: string; evidence: EvidenceRef[] }[]
  mentor: { personId: string; reason: string } | null
  written?: PlanContent
}

export function aiWrittenFields(written: PlanContent | undefined, current: PlanContent): string[] {
  if (!written) return []
  const original = new Map<string, string>()
  for (const goal of written.goals) {
    original.set(`${goal.key}.title`, goal.title)
    original.set(`${goal.key}.why`, goal.why)
    for (const action of goal.actions) original.set(`${action.key}.title`, action.title)
  }
  const fields: [string, string][] = current.goals.flatMap((goal) => [
    [`${goal.key}.title`, goal.title] as [string, string],
    [`${goal.key}.why`, goal.why] as [string, string],
    ...goal.actions.map((action): [string, string] => [`${action.key}.title`, action.title]),
  ])
  return fields.filter(([key, value]) => original.get(key) === value).map(([key]) => key)
}

export const CHECK_IN_DAYS = 30
export const APPROVAL_STALE_DAYS = 14

export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

export function actionsOf(content: PlanContent): PlanAction[] {
  return content.goals.flatMap((goal) => goal.actions)
}

export function progressOf(content: PlanContent) {
  const actions = actionsOf(content)
  const open = actions.filter((action) => !action.doneAt).map((action) => action.dueOn)
  return {
    total: actions.length,
    done: actions.length - open.length,
    nextDueOn: open.length ? (open.sort()[0] ?? null) : null,
  }
}

export function overdueActions(content: PlanContent, today: string): PlanAction[] {
  return actionsOf(content).filter((action) => !action.doneAt && action.dueOn < today)
}

export type StalledReason = 'overdue' | 'waiting_leader'

export function stalledReason(
  plan: { status: PlanStatus; nextDueOn: string | null; draftedAt: string | null },
  today: string,
): StalledReason | null {
  if (plan.status === 'active' && plan.nextDueOn && plan.nextDueOn < today) return 'overdue'
  if (
    plan.status === 'to_approve' &&
    plan.draftedAt &&
    addDays(plan.draftedAt.slice(0, 10), APPROVAL_STALE_DAYS) < today
  )
    return 'waiting_leader'
  return null
}

export const shortDate = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`
