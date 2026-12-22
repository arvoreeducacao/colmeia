import { z } from 'zod'
import { scheduledEmail } from '../../../../src/flows/model.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import type { Status } from '../../ui/status-dot.js'
import type { StepView } from './api.js'
import { unfinished } from './journey-step.js'
import { messages } from './messages.js'
import { localDate } from './view.js'

const text = messages.emails

export const isEmail = (step: Pick<StepView, 'definition'>) => step.definition.action === 'draft_email'

const outputSchema = z.object({
  draft: z.string().nullable().optional(),
  sentAt: z.string().nullable().optional(),
  approvedAt: z.string().nullable().optional(),
  agenda: z.string().nullable().optional(),
})
export type EmailOutput = z.infer<typeof outputSchema>

export function emailOutput(step: Pick<StepView, 'output'>): EmailOutput {
  const parsed = outputSchema.safeParse(step.output ?? {})
  return parsed.success ? parsed.data : {}
}

export type EmailState = keyof typeof text.states

export function emailState(step: Pick<StepView, 'status' | 'output' | 'canDecide' | 'approval'>): EmailState {
  const output = emailOutput(step)
  if (step.status === 'skipped') return 'skipped'
  if (step.status === 'done') return output.sentAt ? 'sent' : 'byHand'
  if (step.status === 'failed') return 'failed'
  if (step.status === 'awaiting_approval') {
    if (unfinished(output.draft ?? '')) return 'complete'
    if (step.canDecide) return 'yours'
    if (step.approval === 'payroll') return 'payroll'
    return step.approval === 'leader' ? 'leader' : 'peopleTeam'
  }
  if (step.status === 'waiting' && output.draft) return output.approvedAt ? 'scheduled' : 'failed'
  return 'later'
}

export const emailDots: Record<EmailState, Status> = {
  sent: 'ok',
  byHand: 'ok',
  complete: 'warn',
  yours: 'warn',
  peopleTeam: 'warn',
  payroll: 'warn',
  leader: 'warn',
  scheduled: 'info',
  failed: 'risk',
  later: 'idle',
  skipped: 'idle',
}

export function emailTitle(name: string): string {
  const short = name.replace(/^e-mail d[aoe]\s+/i, '')
  return short.charAt(0).toUpperCase() + short.slice(1)
}

export function emailWhen(step: Pick<StepView, 'definition' | 'output' | 'dueDate'>): string | null {
  const { sentAt } = emailOutput(step)
  if (sentAt) return formatCalendarDate(localDate(sentAt))
  if (!step.dueDate) return null
  return interpolate(scheduledEmail(step.definition) ? text.at : text.until, {
    date: formatCalendarDate(step.dueDate),
  })
}

export const emailRoute = (requestId: string, stepKey: string) =>
  `/admissions/${encodeURIComponent(requestId)}/emails/${encodeURIComponent(stepKey)}`

export const byEmailDate = (steps: readonly StepView[]): StepView[] =>
  [...steps].sort((a, b) => {
    const date = (step: StepView) => {
      const { sentAt } = emailOutput(step)
      return sentAt ? localDate(sentAt) : (step.dueDate ?? '9999')
    }
    return date(a).localeCompare(date(b)) || a.position - b.position
  })
