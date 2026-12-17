import { formatCalendarDate, plural } from '../../i18n/format.js'
import { messages } from './messages.js'

const text = messages.person

function monthsBetween(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number)
  const [toYear, toMonth, toDay] = to.split('-').map(Number)
  if (!fromYear || !fromMonth || !fromDay || !toYear || !toMonth || !toDay) return 0
  const months = (toYear - fromYear) * 12 + (toMonth - fromMonth) - (toDay < fromDay ? 1 : 0)
  return Math.max(0, months)
}

export function tenure(startDate: string, today: string): string {
  const months = monthsBetween(startDate, today)
  if (months === 0) return text.tenure.lessThanAMonth
  return [plural(Math.floor(months / 12), text.tenure.years), plural(months % 12, text.tenure.months)]
    .filter(Boolean)
    .join(' e ')
}

export function localToday(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

export function dateRange(from: string, to: string): string {
  if (from === to) return formatCalendarDate(from, 'long')
  const end = formatCalendarDate(to, 'long')
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8, 10))} a ${end}`
  return `${formatCalendarDate(from)} a ${end}`
}

export function formatPhone(value: string): string {
  const digits = value.replace(/[\s().-]/g, '')
  const brazil = /^(?:\+?55)?([1-9]\d)(\d{4,5})(\d{4})$/.exec(digits)
  if (!brazil) return value
  const [, area, first, last] = brazil
  return `+55 (${area}) ${first}-${last}`
}
