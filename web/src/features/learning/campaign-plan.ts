import { interpolate, plural } from '../../i18n/format.js'
import type { CampaignAudience, CampaignPlan, PhishingBoard } from './phishing-api.js'
import { phishingMessages } from './phishing-messages.js'

const text = phishingMessages.editor

export const emailOptions = [1, 2, 3, 4, 5, 6]
export const gapOptions = [3, 7, 14, 21, 30, 60]
export const windowOptions = [3, 5, 10, 20, 30]
export const repeatOptions = [0, 15, 30, 60, 90, 180, 365]
export const recurrenceOptions = [0, 1, 3, 6, 12]
export const weekOrder = [1, 2, 3, 4, 5, 6, 0]
export const hourOptions = Array.from({ length: 25 }, (_, hour) => hour)

export type EditorState = {
  name: string
  audience: CampaignAudience
  scenarioKeys: string[]
  plan: CampaignPlan
}

export function roundDays(plan: CampaignPlan): number {
  return plan.windowDays + (plan.emailsPerPerson - 1) * plan.gapDays
}

export function withOption(options: readonly number[], value: number): number[] {
  return options.includes(value) ? [...options] : [...options, value].sort((a, b) => a - b)
}

export function editorProblem(state: EditorState): string | null {
  const { plan, audience } = state
  if (!state.name.trim()) return text.problems.name
  if (audience.kind === 'teams' && audience.teamIds.length === 0) return text.problems.teams
  if (audience.kind === 'positions' && audience.positionIds.length === 0) return text.problems.positions
  if (state.scenarioKeys.length === 0) return text.problems.scenarios
  if (plan.sendDays.length === 0) return text.problems.days
  if (plan.endHour <= plan.startHour) return text.problems.hours
  if (plan.everyMonths > 0 && roundDays(plan) > plan.everyMonths * 28) {
    return interpolate(text.problems.overlap, { days: roundDays(plan) })
  }
  return null
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')}${text.summary.and}${words.at(-1)}`
}

export function daysPhrase(sendDays: readonly number[]): string {
  const sorted = weekOrder.filter((day) => sendDays.includes(day))
  if (sorted.length === 7) return text.summary.everyDay
  if (sorted.join() === '1,2,3,4,5') return text.summary.weekdays
  const names = sorted.map((day) => (text.weekdays[day] ?? '').toLowerCase())
  return interpolate(text.summary.on, { days: joinWords(names) })
}

export function planSummary(plan: CampaignPlan): string {
  const emails =
    plan.emailsPerPerson === 1
      ? text.summary.one
      : interpolate(text.summary.many, { count: plan.emailsPerPerson, gap: plan.gapDays })
  const when = interpolate(text.summary.days, {
    days: daysPhrase(plan.sendDays),
    from: plan.startHour,
    to: plan.endHour,
  })
  const recurrence =
    plan.everyMonths > 0
      ? interpolate(text.summary.every, {
          period: (text.recurrence[plan.everyMonths] ?? '').toLowerCase(),
        })
      : text.summary.once
  return [`${emails}, ${when}`, interpolate(text.summary.window, { days: plan.windowDays }), recurrence].join(
    ' ',
  )
}

export function planShort(plan: CampaignPlan): string {
  const emails = plural(plan.emailsPerPerson, text.emails)
  const parts = [
    plan.emailsPerPerson > 1
      ? `${emails}, ${interpolate(text.between, { gap: plural(plan.gapDays, text.days) })}`
      : emails,
  ]
  if (plan.everyMonths > 0) parts.push((text.recurrence[plan.everyMonths] ?? '').toLowerCase())
  return parts.join(' · ')
}

export function audienceSummary(
  audience: CampaignAudience,
  board: Pick<PhishingBoard, 'teams' | 'positions'>,
): string {
  if (audience.kind === 'everyone') return text.audience.everyone
  if (audience.kind === 'security_trained') return text.audience.trainedLong
  if (audience.kind === 'people') return `${text.audience.people} (${audience.personIds.length})`
  const names =
    audience.kind === 'teams'
      ? audience.teamIds.map((id) => board.teams.find((team) => team.id === id)?.name ?? id)
      : audience.positionIds.map((id) => board.positions.find((item) => item.id === id)?.title ?? id)
  const label = audience.kind === 'teams' ? text.audience.teams : text.audience.positions
  return `${label}: ${joinWords(names)}`
}
