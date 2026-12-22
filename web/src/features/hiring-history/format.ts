import { interpolate, plural } from '../../i18n/format.js'
import type { HistoryJob, HistoryPerson, Resume } from './api.js'
import { messages } from './messages.js'

const timeZone = 'America/Sao_Paulo'

type MonthStyle = 'short' | 'long'

type MonthParts = { month: string; year: string }

function monthParts(value: string, style: MonthStyle): MonthParts | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const parts = new Intl.DateTimeFormat('pt-BR', { month: style, year: 'numeric', timeZone }).formatToParts(
    date,
  )
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
  return { month: part('month').replace('.', ''), year: part('year') }
}

const monthYear = ({ month, year }: MonthParts) => `${month} de ${year}`

export function formatMonth(value: string | null, style: MonthStyle = 'short'): string {
  const parts = value ? monthParts(value, style) : null
  return parts ? monthYear(parts) : ''
}

export function yearOf(value: string | null): string | null {
  return (value ? monthParts(value, 'short') : null)?.year ?? null
}

type Period = Pick<HistoryJob, 'startedAt' | 'closedAt' | 'status'>

function range(job: Period, style: MonthStyle): string | null {
  const start = job.startedAt ? monthParts(job.startedAt, style) : null
  const end = job.closedAt ? monthParts(job.closedAt, style) : null
  if (!start || !end || monthYear(start) === monthYear(end)) return null
  return interpolate(messages.period.range, {
    start: start.year === end.year ? start.month : monthYear(start),
    end: monthYear(end),
  })
}

export function formatPeriod(job: Period): string {
  const start = formatMonth(job.startedAt)
  if (!start) return ''
  if (job.status === 'frozen') return interpolate(messages.period.paused, { start })
  if (job.status === 'published') return interpolate(messages.period.since, { start })
  return range(job, 'short') ?? start
}

export function periodSentence(job: Period): string {
  const start = formatMonth(job.startedAt, 'long')
  if (!start) return ''
  if (job.status === 'published') return interpolate(messages.period.since, { start })
  const period = range(job, 'long')
  return period
    ? interpolate(messages.period.from, { period })
    : interpolate(messages.period.in, { period: start })
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function jobsSummary(jobs: readonly HistoryJob[]): string {
  const { summary } = messages
  const text = interpolate(summary.both, {
    first: plural(jobs.length, summary.jobs),
    second: plural(
      jobs.reduce((total, job) => total + job.applications, 0),
      summary.applications,
    ),
  })
  const years = jobs.flatMap((job) => yearOf(job.startedAt) ?? []).sort()
  const from = years[0]
  const to = years.at(-1)
  if (!from || !to) return `${text}.`
  return interpolate(from === to ? summary.year : summary.years, { text, from, to })
}

export const hiresUnknown = (job: Pick<HistoryJob, 'status' | 'type' | 'hired'>) =>
  job.hired === 0 && job.status === 'closed' && job.type !== 'vacancy_type_talent_pool'

export function jobSummary(job: HistoryJob): string {
  const { summary } = messages
  const text = sentence(
    interpolate(summary.both, {
      first: plural(job.applications, summary.applications),
      second: hiresUnknown(job) ? summary.hiresUnknown : plural(job.hired, summary.hired),
    }),
  )
  const period = periodSentence(job)
  return period ? interpolate(summary.period, { text, period }) : `${text}.`
}

export function reasonLabel(reason: string | null): string {
  return reason ? (messages.reasons[reason] ?? messages.otherReason) : messages.noReason
}

export function resultLabel(person: Pick<HistoryPerson, 'status' | 'reason'>): string {
  if (person.status === 'reproved') return reasonLabel(person.reason)
  return messages.results[person.status as keyof typeof messages.results] ?? messages.results.in_process
}

function monthOfResume(value: string | null): string {
  if (!value) return ''
  return value.length === 4 ? value : formatMonth(`${value}-15T12:00:00.000Z`)
}

export function experiencePeriod(job: Resume['experience'][number]): string {
  const start = monthOfResume(job.start)
  const end = monthOfResume(job.end)
  if (start && end) return start === end ? start : interpolate(messages.period.range, { start, end })
  return start ? interpolate(messages.period.since, { start }) : end
}

export function educationLine(entry: Resume['education'][number]): string {
  const { startYear, endYear } = entry
  const years =
    startYear && endYear && startYear !== endYear
      ? interpolate(messages.period.range, { start: startYear, end: endYear })
      : String(endYear ?? startYear ?? '')
  return [
    entry.level ? (messages.levels[entry.level] ?? entry.level) : '',
    entry.status ? (messages.educationStatus[entry.status] ?? '') : '',
    years,
  ]
    .filter(Boolean)
    .join(', ')
}

export type TextBlock = { kind: 'paragraph'; text: string } | { kind: 'list'; items: string[] }

const bullet = /^(?:[-–—•·*▪►✓✔➤]|\p{Extended_Pictographic}\uFE0F?)\s*(?=\S)/u

export function textBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (!bullet.test(line)) {
      blocks.push({ kind: 'paragraph', text: line })
      continue
    }
    const item = line.replace(bullet, '')
    const last = blocks.at(-1)
    if (last?.kind === 'list') last.items.push(item)
    else blocks.push({ kind: 'list', items: [item] })
  }
  return blocks
}

export function withKeys<T>(items: readonly T[], keyOf: (item: T) => string): { key: string; item: T }[] {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const base = keyOf(item)
    const uses = seen.get(base) ?? 0
    seen.set(base, uses + 1)
    return { key: uses ? `${base}#${uses}` : base, item }
  })
}
