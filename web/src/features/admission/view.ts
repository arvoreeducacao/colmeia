import { z } from 'zod'
import { addDays, OUTSIDE_IMPORT } from '../../../../src/flows/model.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import type { AdmissionRequest, BookedMeeting, RecordView, StepView } from './api.js'
import { messages } from './messages.js'

export const timeZone = 'America/Sao_Paulo'

export type Phase = 'before' | 'first_day' | 'after'
export type StepTone = 'done' | 'skipped' | 'attention' | 'agent' | 'next'

export const phaseOf = (step: Pick<StepView, 'definition'>): Phase =>
  step.definition.day < 0 ? 'before' : step.definition.day === 0 ? 'first_day' : 'after'

const byDueDate = (steps: StepView[]) =>
  [...steps].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))

export function phases(steps: readonly StepView[]): { phase: Phase; steps: StepView[] }[] {
  const order: Phase[] = ['before', 'first_day', 'after']
  return order
    .map((phase) => ({ phase, steps: byDueDate(steps.filter((step) => phaseOf(step) === phase)) }))
    .filter((group) => group.steps.length > 0)
}

const handoffSchema = z.object({
  draft: z.object({ title: z.string().min(1), body: z.string().min(1) }),
  sentAt: z.string().nullable().optional(),
})

export type HandoffDraft = z.infer<typeof handoffSchema>['draft']

export function handoffDraft(step: Pick<StepView, 'status' | 'output'>): HandoffDraft | null {
  if (step.status !== 'waiting') return null
  const parsed = handoffSchema.safeParse(step.output ?? {})
  if (!parsed.success || parsed.data.sentAt) return null
  return parsed.data.draft
}

const missingSchema = z.object({ missing: z.enum(['leader', 'position']) })

export type RecordGap = z.infer<typeof missingSchema>['missing']

export function recordGap(
  step: Pick<StepView, 'status'> & Partial<Pick<StepView, 'output'>>,
): RecordGap | null {
  if (step.status !== 'waiting') return null
  const parsed = missingSchema.safeParse(step.output ?? {})
  return parsed.success ? parsed.data.missing : null
}

export function toneOf(
  step: Pick<StepView, 'status' | 'owner'> & Partial<Pick<StepView, 'output'>>,
): StepTone {
  if (step.status === 'done') return 'done'
  if (step.status === 'skipped') return 'skipped'
  if (step.status === 'awaiting_approval' || step.status === 'failed') return 'attention'
  if (step.status === 'waiting')
    return step.owner === 'agent' && !handoffDraft(step) && !recordGap(step) ? 'agent' : 'attention'
  if (step.status === 'running') return 'agent'
  return 'next'
}

export function progress(steps: readonly Pick<StepView, 'status'>[]): {
  done: number
  total: number
  skipped: number
} {
  const planned = steps.filter((step) => step.status !== 'skipped')
  return {
    done: planned.filter((step) => step.status === 'done').length,
    total: planned.length,
    skipped: steps.length - planned.length,
  }
}

export function stepNote(
  step: Pick<StepView, 'status' | 'note'>,
  outsidePlan: string = messages.step.outsidePlan,
): string | null {
  if (step.status === 'skipped' && step.note === OUTSIDE_IMPORT) return outsidePlan
  return step.note
}

export const byAction = <T extends Pick<StepView, 'definition'>>(steps: readonly T[], action: string) =>
  steps.find((step) => step.definition.action === action)

export function localDate(at: Date | string, zone = timeZone): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(typeof at === 'string' ? new Date(at) : at)
}

export function clock(at: string, zone = timeZone): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(
    new Date(at),
  )
}

export function dayLabel(date: string): string {
  const value = new Date(`${date}T12:00:00Z`)
  const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(value)
  const label = `${weekday}, ${formatCalendarDate(date)}`
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export const nameInTitle = (title: string) =>
  title.replace(/^(Admissão|Desligamento|Cargo e salário)\s*·\s*/i, '')

export function personName(request: AdmissionRequest, record: RecordView | null): string {
  if (record) return record.record.preferredName ?? record.record.name
  return nameInTitle(request.title)
}

export function fullName(request: AdmissionRequest, record: RecordView | null): string {
  return record?.record.name ?? nameInTitle(request.title)
}

export function startDateOf(request: AdmissionRequest, record: RecordView | null): string | null {
  return request.anchorDate ?? record?.record.startDate ?? null
}

export function arrivalTitle(name: string, startDate: string | null, today: string): string {
  const text = messages.page.arrives
  if (!startDate) return interpolate(text.unknown, { name })
  if (startDate === today) return interpolate(text.today, { name })
  if (startDate === addDays(today, 1)) return interpolate(text.tomorrow, { name })
  const date = formatCalendarDate(startDate)
  return interpolate(startDate < today ? text.past : text.future, { name, date })
}

export type WeekItem = {
  key: string
  title: string
  date: string | null
  time: string | null
  hostId: string | null
  with: 'people_team' | 'leader' | null
  movedFrom: string | null
  booked: boolean
}

export function weekItems(
  step: StepView | undefined,
  booked: readonly BookedMeeting[],
  anchor: string | null,
) {
  if (!step) return []
  const items: WeekItem[] = step.definition.meetings.map((meeting) => {
    const done = booked.find((entry) => entry.key === meeting.key)
    if (done) {
      return {
        key: meeting.key,
        title: done.title,
        date: localDate(done.startsAt),
        time: clock(done.startsAt),
        hostId: done.hostId,
        with: meeting.with,
        movedFrom: done.movedFrom ? clock(done.movedFrom) : null,
        booked: true,
      }
    }
    return {
      key: meeting.key,
      title: meeting.title,
      date: anchor ? addDays(anchor, meeting.day) : null,
      time: meeting.time,
      hostId: null,
      with: meeting.with,
      movedFrom: null,
      booked: false,
    }
  })
  return items.sort((a, b) =>
    `${a.date ?? ''}${a.time ?? ''}`.localeCompare(`${b.date ?? ''}${b.time ?? ''}`),
  )
}

export function groupByDay(items: readonly WeekItem[]): { date: string | null; items: WeekItem[] }[] {
  const groups: { date: string | null; items: WeekItem[] }[] = []
  for (const item of items) {
    const last = groups.at(-1)
    if (last && last.date === item.date) last.items.push(item)
    else groups.push({ date: item.date, items: [item] })
  }
  return groups
}

export function stepWhen(step: Pick<StepView, 'dueDate' | 'definition'>): string | null {
  if (!step.dueDate) return null
  return interpolate(step.definition.until ? messages.step.due : messages.step.on, {
    date: formatCalendarDate(step.dueDate),
  })
}
