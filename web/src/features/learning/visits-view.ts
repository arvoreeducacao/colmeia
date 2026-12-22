import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { Status } from '../../ui/status-dot.js'
import type { TrainingRecord } from './api.js'
import type { ContentWatch, PersonViews, PersonWatch } from './visits-api.js'
import { visitsMessages } from './visits-messages.js'

const t = visitsMessages
const timeZone = 'America/Sao_Paulo'

export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes === 0) return t.underMinute
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`
}

const dayOf = (at: Date) => at.toLocaleDateString('en-CA', { timeZone })

const dayMonth = (date: string, now: Date) =>
  date.slice(0, 4) === dayOf(now).slice(0, 4)
    ? formatCalendarDate(date, 'long').replace(/ de \d{4}$/, '')
    : formatCalendarDate(date, 'long')

export function moment(at: string, now: Date): string {
  const date = new Date(at)
  const [hour, minute] = date
    .toLocaleTimeString('pt-BR', { timeZone, hour: 'numeric', minute: '2-digit', hour12: false })
    .split(':')
  const time = `${Number(hour)}h${minute}`
  const day = dayOf(date)
  if (day === dayOf(now)) return interpolate(t.today, { time })
  if (day === dayOf(new Date(now.getTime() - 86_400_000))) return interpolate(t.yesterday, { time })
  return dayMonth(day, now)
}

export function timeText(record: Pick<TrainingRecord, 'stage'>, watch: PersonWatch | undefined): string {
  if (!watch || watch.seconds === null) {
    return record.stage === 'not_started' ? visitsMessages.person.opens.zero : t.noRecord
  }
  return duration(watch.seconds)
}

export function situation(
  record: Pick<TrainingRecord, 'stage'>,
  watch: PersonWatch | undefined,
): { status: Status; label: string } {
  const names = t.situations
  if (record.stage === 'done')
    return watch?.quick ? { status: 'warn', label: names.quick } : { status: 'ok', label: names.done }
  if (watch?.stalled && watch.idleDays)
    return { status: 'warn', label: plural(watch.idleDays, names.stalled) }
  return record.stage === 'in_progress'
    ? { status: 'warn', label: names.in_progress }
    : { status: 'idle', label: names.not_started }
}

export type WatchGroup = { id: 'videos' | 'others' | 'lessons'; contents: ContentWatch[] }

const openContents = new Set(['material', 'track', 'survey'])

export function watchGroups(contents: readonly ContentWatch[]): WatchGroup[] {
  const groups: WatchGroup[] = [
    { id: 'videos', contents: contents.filter((item) => item.kind === 'video') },
    { id: 'others', contents: contents.filter((item) => openContents.has(item.kind)) },
    {
      id: 'lessons',
      contents: contents.filter((item) => item.kind !== 'video' && !openContents.has(item.kind)),
    },
  ]
  return groups.filter((group) => group.contents.length > 0)
}

export function opensText(content: ContentWatch, now = new Date()): string {
  if (content.state === 'locked' && content.opensOn)
    return interpolate(t.person.opensOn, { date: dayMonth(content.opensOn, now) })
  if (content.opens === 0 && content.state === 'done') return t.person.completedBefore
  return plural(content.opens, t.person.opens)
}

export function watched(content: ContentWatch): { text: string; share: number | null } | null {
  if (content.opens === 0) return null
  if (content.kind === 'video' && content.minutes) {
    const length = content.minutes * 60
    const seconds = Math.min(content.seconds, length)
    return {
      text: interpolate(t.person.watched, { done: Math.round(seconds / 60), total: content.minutes }),
      share: Math.round((100 * seconds) / length),
    }
  }
  const done = content.state === 'done' ? t.person.completed : null
  const time = content.kind === 'material' ? null : duration(content.seconds)
  const text = [time, done].filter(Boolean).join(', ')
  return text ? { text: text.charAt(0).toUpperCase() + text.slice(1), share: null } : null
}

export function viewsSummary(views: PersonViews, own: boolean): string {
  const words = own ? t.mine : t.person
  const track = views.track.title
  if (views.contents.every((content) => content.opens === 0)) {
    const started = views.contents.some((content) => content.state === 'done')
    const text = started ? words.partBefore : words.nothing
    return interpolate(views.completed ? words.noRecord : text, { track })
  }
  const time = duration(views.seconds)
  const summary = interpolate(t.person.summary, {
    time: time.charAt(0).toUpperCase() + time.slice(1),
    track,
  })
  return views.stoppedAt ? summary + interpolate(words.stopped, { title: views.stoppedAt }) : summary
}
