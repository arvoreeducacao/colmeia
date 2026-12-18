import { plural } from '../../i18n/format.js'
import { type Caring, caringAreas } from './decisions.js'
import { decideMessages } from './messages.js'
import type { WorkArea, WorkItem } from './work-api.js'

const t = decideMessages

export function caringTotal(caring: Caring): number {
  return caringAreas.reduce((sum, area) => sum + (caring[area] ?? 0), 0)
}

export function caringParts(caring: Caring): string[] {
  return caringAreas.flatMap((area) => {
    const count = caring[area] ?? 0
    return count > 0 ? [plural(count, t.caring.parts[area])] : []
  })
}

export function listOf(parts: readonly string[]): string {
  return new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(parts)
}

export const caringPaths: Record<(typeof caringAreas)[number], string> = {
  openings: '/openings',
  enter_and_leave: '/admissions',
  probation: '/probation',
  climate: '/climate',
}

const areaPaths: Record<WorkArea, string> = {
  openings: '/openings',
  enter_and_leave: '/admissions',
  probation: '/probation',
  leadership: '/leadership',
  climate: '/climate',
  performance: '/reviews/cycles',
}

export function workPath(item: WorkItem): string {
  const ref = item.subjectRef
  if (ref?.startsWith('opening:')) return `/openings/${ref.slice('opening:'.length)}`
  if (ref?.startsWith('pulse_survey:')) return `/climate/surveys/${ref.slice('pulse_survey:'.length)}`
  if (ref?.startsWith('flow_request:') && item.agent.endsWith('admission')) {
    return `/admissions/${ref.slice('flow_request:'.length)}`
  }
  if (ref?.startsWith('flow_request:') && item.agent.endsWith('offboarding')) {
    return `/offboardings/${ref.slice('flow_request:'.length)}`
  }
  return areaPaths[item.area]
}

const actionTexts: Record<string, { zero: string; one: string; other: string }> = t.done.actions

export function workText(item: WorkItem): string {
  return plural(item.count, actionTexts[item.action] ?? t.done.other[item.area])
}

const zone = 'America/Sao_Paulo'
const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const timeFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: zone, hour: '2-digit', minute: '2-digit' })

export function workTime(at: string, now: Date): string {
  const date = new Date(at)
  if (dayFormat.format(date) !== dayFormat.format(now)) return t.done.yesterday
  return timeFormat.format(date)
}

export function caringLine(caring: Caring): { total: string; parts: string } | null {
  const total = caringTotal(caring)
  if (total === 0) return null
  return { total: plural(total, t.caring.total), parts: listOf(caringParts(caring)) }
}
