import { formatCalendarDate, interpolate, type PluralForms, plural } from '../../i18n/format.js'
import type { Finding, OpeningFunnel } from './api.js'
import { indicatorsMessages as t } from './messages.js'

const paramsOf = (finding: Finding) =>
  Object.fromEntries(
    Object.entries(finding.params).map(([key, value]) => [
      key,
      key === 'first' && typeof value === 'string' ? formatCalendarDate(value) : value,
    ]),
  )

const sentenceCase = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

type CountedText = string | (PluralForms & { by: string })

function write(text: CountedText, finding: Finding): string {
  const template = typeof text === 'string' ? text : plural(Number(finding.params[text.by] ?? 0), text)
  return interpolate(template, paramsOf(finding))
}

export function findingTitle(finding: Finding): string {
  return sentenceCase(write(t.note.findings[finding.kind].title, finding))
}

export function findingWhy(finding: Finding): string {
  const why = write(t.note.findings[finding.kind].why, finding)
  if (finding.kind !== 'vacation_due') return why
  const { estimated, onlyEstimated } = t.note.findings.vacation_due
  const count = Number(finding.params.estimated ?? 0)
  return why + (count === 1 && finding.params.count === 1 ? onlyEstimated : plural(count, estimated))
}

export function changeText(now: number, before: number, days: number): string {
  const diff = now - before
  if (diff === 0) return interpolate(t.kpis.change.same, { days })
  return interpolate(diff > 0 ? t.kpis.change.up : t.kpis.change.down, { count: Math.abs(diff), days })
}

type Stage = OpeningFunnel['stages'][number]

export function conversion(stage: Stage, previous: Stage | undefined): string | null {
  if (!previous || previous.reached === 0) return null
  return `${Math.round((stage.reached / previous.reached) * 100)}%`
}

export function pendingFindings(note: { findings: readonly Finding[] } | null): Finding[] {
  return note ? note.findings.filter((finding) => finding.status === 'proposed' && finding.action) : []
}
