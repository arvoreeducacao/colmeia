import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { Notice } from './api.js'
import { messages } from './messages.js'

const t = messages.severance

export const daysUntil = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

export function leavingTitle(name: string, lastDay: string | null, today: string): string {
  const p = messages.page.leaves
  if (!lastDay) return interpolate(p.unknown, { name })
  if (lastDay === today) return interpolate(p.today, { name })
  return interpolate(lastDay > today ? p.future : p.past, { name, date: formatCalendarDate(lastDay) })
}

export const noticeTotal = (notice: Notice) =>
  notice.days + (notice.kind === 'worked' ? (notice.paidDays ?? 0) : 0)

export function noticeLabel(notice: Notice): string {
  const paid = notice.kind === 'worked' ? (notice.paidDays ?? 0) : 0
  if (paid > 0) return interpolate(t.noticeSplit, { worked: notice.days, paid })
  return interpolate(t.noticeKinds[notice.kind], { days: notice.days })
}

export function payByWhen(payBy: string, today: string): { when: string; late: boolean } {
  const days = daysUntil(today, payBy)
  if (days < 0) return { when: t.overdue, late: true }
  return { when: plural(days, t.due), late: false }
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

export function splitHint(total: number, maxWorked: number): string {
  const f = messages.severance.fix
  const worked = Math.min(Math.max(0, total), maxWorked)
  const paid = Math.max(0, total - worked)
  return paid > 0 ? interpolate(f.split, { worked, paid }) : interpolate(f.workedOnly, { worked })
}
