import type { BookedMeeting } from './model.js'
import { dayLabel, localDate, zonedTime } from './time.js'

export const EMAIL_TIME = '09:00'

function shortClock(at: Date, timeZone: string): string {
  const [hour, minute] = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(at)
    .split(':')
  return `${Number(hour)}h${minute === '00' ? '' : minute}`
}

export function firstDayAgenda(
  meetings: readonly Pick<BookedMeeting, 'title' | 'startsAt'>[],
  startDate: string | null,
  timeZone: string,
): string | null {
  if (!startDate) return null
  const lines = [...meetings]
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .filter((meeting) => localDate(new Date(meeting.startsAt), timeZone) === startDate)
    .map((meeting) => `${shortClock(new Date(meeting.startsAt), timeZone)}: ${meeting.title}`)
  return lines.length > 0 ? lines.join('\n') : null
}

export const sendMoment = (date: string | null, timeZone: string): Date | null =>
  date ? zonedTime(date, EMAIL_TIME, timeZone) : null

export const sendMomentText = (at: Date, timeZone: string): string =>
  `${dayLabel(localDate(at, timeZone), timeZone)}, às ${shortClock(at, timeZone)}`
