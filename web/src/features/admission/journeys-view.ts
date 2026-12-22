import { addDays } from '../../../../src/flows/model.js'
import { dayNumber, firstDaysEnd, ninetyDaysEnd, phaseOfDay, phaseOn } from '../../../../src/journey/model.js'
import { interpolate, plural } from '../../i18n/format.js'
import type { Status } from '../../ui/status-dot.js'
import type { StepView } from './api.js'
import type {
  BoardRow,
  JourneyContent,
  JourneyConversation,
  JourneyPhase,
  OwnJourney,
} from './journeys-api.js'
import { journeysMessages } from './journeys-messages.js'

const text = journeysMessages

export { dayNumber, firstDaysEnd, ninetyDaysEnd, phaseOfDay }

export const phaseOrder: readonly JourneyPhase[] = ['before', 'first_days', 'ninety_days']

export type Mark = { status: Status; label: string }

const dayMonthFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

export const dayMonth = (date: string) => dayMonthFormat.format(new Date(`${date}T12:00:00Z`))

export const currentPhase = (startDate: string | null, today: string): JourneyPhase =>
  phaseOn(startDate, today) ?? 'ninety_days'

export function phaseDates(startDate: string | null): Record<JourneyPhase, string> {
  if (!startDate)
    return { before: text.tabs.noDate, first_days: text.tabs.noDate, ninety_days: text.tabs.noDate }
  const end = firstDaysEnd(startDate)
  const sameMonth = startDate.slice(0, 7) === end.slice(0, 7)
  return {
    before: interpolate(text.tabs.until, { date: dayMonth(addDays(startDate, -1)) }),
    first_days: interpolate(text.tabs.between, {
      start: sameMonth ? Number(startDate.slice(8)) : dayMonth(startDate),
      end: dayMonth(end),
    }),
    ninety_days: interpolate(text.tabs.until, { date: dayMonth(ninetyDaysEnd(startDate)) }),
  }
}

const conversationMark = (conversations: readonly JourneyConversation[]): Mark => {
  const waiting = conversations.find((item) => item.status === 'ready')
  if (waiting) return { status: 'warn', label: interpolate(text.status.decision, { day: waiting.day }) }
  const next = conversations.find((item) => item.status === 'scheduled' || item.status === 'asking')
  if (next)
    return {
      status: next.status === 'asking' ? 'info' : 'idle',
      label: interpolate(text.status.next, { day: next.day, date: dayMonth(next.dueOn) }),
    }
  const held = [...conversations].reverse().find((item) => item.status === 'decided')
  return held
    ? { status: 'ok', label: interpolate(text.status.held, { day: held.day }) }
    : { status: 'idle', label: text.status.noConversations }
}

export function rowMark(row: BoardRow): Mark {
  if (row.status === 'failed') return { status: 'risk', label: text.status.failed }
  if (row.status === 'awaiting_plan_approval') return { status: 'warn', label: text.status.plan }
  if (row.emails.length > 0) return { status: 'warn', label: plural(row.emails.length, text.status.emails) }
  if (row.decisions > 0) return { status: 'warn', label: plural(row.decisions, text.status.decisions) }
  if (row.phase === 'first_days') {
    if (!row.contents) return { status: 'idle', label: text.status.noContents }
    return {
      status: row.contents.seen > 0 ? 'ok' : 'idle',
      label: interpolate(text.status.seen, row.contents),
    }
  }
  if (row.phase === 'ninety_days') return conversationMark(row.conversations)
  return { status: 'ok', label: text.status.onTime }
}

export type EmailToRead = BoardRow['emails'][number] & { requestId: string; title: string }

export function firstEmail(rows: readonly BoardRow[]): EmailToRead | null {
  return (
    rows
      .flatMap((row) => row.emails.map((email) => ({ ...email, requestId: row.id, title: row.title })))
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))[0] ?? null
  )
}

export function emailMoment(email: Pick<EmailToRead, 'dueDate' | 'scheduled'>, today: string): string {
  if (!email.dueDate) return text.hero.noDate
  const template = email.dueDate < today ? text.hero.late : email.scheduled ? text.hero.at : text.hero.until
  return interpolate(template, { date: dayMonth(email.dueDate) })
}

export const stepPhase = (step: Pick<StepView, 'definition'>): JourneyPhase => phaseOfDay(step.definition.day)

export const waitingIn = (steps: readonly StepView[], phase: JourneyPhase): number =>
  steps.filter((step) => stepPhase(step) === phase && step.status === 'awaiting_approval' && step.canDecide)
    .length

export const isCheckin = (step: Pick<StepView, 'definition'>) => step.definition.action === 'send_checkin'

const checkinOutput = (output: unknown) =>
  (output ?? {}) as { answers?: unknown; noAnswer?: boolean; sentAt?: string | null }

export function checkinMark(step: StepView): Mark {
  const t = text.followUp.checkin
  const output = checkinOutput(step.output)
  if (step.status === 'skipped') return { status: 'idle', label: t.skipped }
  if (output.answers) return { status: 'ok', label: t.answered }
  if (output.noAnswer) return { status: 'warn', label: t.noAnswer }
  if (step.status === 'awaiting_approval') return { status: 'warn', label: t.toApprove }
  if (output.sentAt) return { status: 'info', label: t.waiting }
  if (step.status === 'done') return { status: 'ok', label: t.answered }
  return {
    status: 'idle',
    label: step.dueDate ? interpolate(t.planned, { date: dayMonth(step.dueDate) }) : t.later,
  }
}

export function conversationState(item: JourneyConversation, name: string): Mark {
  const t = text.followUp.conversationStatus
  if (item.held) return { status: 'warn', label: t.held }
  if (item.status === 'asking') {
    if (item.personAnswered && item.leaderAnswered) return { status: 'info', label: t.askingBoth }
    if (item.personAnswered) return { status: 'info', label: t.askingPerson }
    if (item.leaderAnswered) return { status: 'info', label: interpolate(t.askingLeader, { name }) }
    return { status: 'info', label: t.askingNone }
  }
  const dots = { scheduled: 'idle', ready: 'warn', decided: 'ok', missed: 'idle', closed: 'idle' } as const
  return {
    status: dots[item.status],
    label: interpolate(t[item.status], { date: dayMonth(item.dueOn) }),
  }
}

export function contentMark(content: JourneyContent): Mark {
  const t = text.contents
  if (content.state === 'done') return { status: 'ok', label: t.done }
  if (content.state === 'locked')
    return {
      status: 'idle',
      label: content.opensOn ? interpolate(t.opensOn, { date: dayMonth(content.opensOn) }) : t.afterPrevious,
    }
  return { status: 'idle', label: t.notYet }
}

export function ownTitle(own: OwnJourney, today: string): string {
  const t = text.mine
  const name = own.name.trim().split(/\s+/)[0] ?? own.name
  if (!own.startDate || !own.phase) return t.after
  if (own.phase === 'before') return interpolate(t.before, { name })
  const day = dayNumber(own.startDate, today)
  const ordinal = t.ordinals[day - 1]
  return ordinal ? interpolate(t.ordinalDay, { name, ordinal }) : interpolate(t.numberedDay, { name, day })
}

const isOpen = (content: JourneyContent) => content.state === 'now' || content.state === 'open'

export function ownSummary(own: OwnJourney): string {
  const t = text.mine
  if (own.phase === 'before' && own.startDate)
    return interpolate(t.startsOn, { date: dayMonth(own.startDate) })
  if (own.contents.length === 0) return own.phase ? t.noContents : t.afterSummary
  const seen = own.contents.filter((content) => content.state === 'done').length
  const left = own.contents.filter(isOpen).length
  return interpolate(t.seen, { seen, total: own.contents.length }) + plural(left, t.left)
}

export type OwnGroups = {
  next: JourneyContent | null
  now: JourneyContent[]
  week: JourneyContent[]
  later: JourneyContent[]
  done: JourneyContent[]
}

export function ownGroups(own: OwnJourney, today: string): OwnGroups {
  const next = own.contents.find((content) => content.state === 'now') ?? null
  const weekEnd = own.startDate ? firstDaysEnd(own.startDate) : null
  const groups: OwnGroups = { next, now: [], week: [], later: [], done: [] }
  for (const content of own.contents) {
    if (content === next) continue
    if (content.state === 'done') {
      if (own.phase === 'first_days' && content.completedOn === today) groups.now.push(content)
      else groups.done.push(content)
    } else if (!content.opensOn) groups.now.push(content)
    else if (weekEnd && content.opensOn <= weekEnd) groups.week.push(content)
    else groups.later.push(content)
  }
  return groups
}
