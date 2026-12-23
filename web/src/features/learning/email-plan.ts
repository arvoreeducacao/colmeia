import { interpolate, plural } from '../../i18n/format.js'
import { emailMessages } from './email-messages.js'
import type { EmailBoard, EmailPlan, EmailStep, SettingsStep, TrackAudience } from './emails-api.js'

const text = emailMessages.editor

export const gapOptions = [3, 7, 14, 21, 30, 60]
export const windowOptions = [3, 5, 10, 20, 30]
export const repeatOptions = [0, 15, 30, 60, 90, 180, 365]
export const recurrenceOptions = [0, 1, 3, 6, 12]
export const weekOrder = [1, 2, 3, 4, 5, 6, 0]
export const hourOptions = Array.from({ length: 25 }, (_, hour) => hour)

export type EditorUnit = { id: string; title: string; steps: SettingsStep[] }

export type EditorState = {
  title: string
  type: string
  required: boolean
  dueOn: string | null
  audience: TrackAudience
  plan: EmailPlan
  units: EditorUnit[]
}

export const isEmail = (step: SettingsStep): step is EmailStep => step.kind === 'email'

export function emailsOf(state: Pick<EditorState, 'units'>): EmailStep[] {
  return state.units.flatMap((unit) => unit.steps.filter(isEmail))
}

export function roundDays(plan: EmailPlan, emails: number): number {
  return plan.windowDays + (Math.max(1, emails) - 1) * plan.gapDays
}

export function withOption(options: readonly number[], value: number): number[] {
  return options.includes(value) ? [...options] : [...options, value].sort((a, b) => a - b)
}

export function editorProblem(state: EditorState, hasLessons: boolean): string | null {
  const { plan, audience } = state
  const emails = emailsOf(state)
  if (!state.title.trim()) return text.problems.name
  if (audience.kind === 'teams' && audience.teamIds.length === 0) return text.problems.teams
  if (audience.kind === 'positions' && audience.positionIds.length === 0) return text.problems.positions
  if (audience.kind === 'people' && audience.personIds.length === 0) return text.problems.people
  if (!hasLessons && emails.length === 0) return text.problems.steps
  if (emails.some((step) => !step.title.trim())) return text.problems.stepTitle
  for (const step of emails) {
    if (step.email.type === 'bait' && step.email.scenarioKeys.length === 0) return text.problems.scenarios
    if (step.email.type === 'plain' && (!step.email.subject.trim() || step.email.body.length === 0))
      return text.problems.plain
  }
  if (emails.length === 0) return null
  if (plan.sendDays.length === 0) return text.problems.days
  if (plan.endHour <= plan.startHour) return text.problems.hours
  if (plan.everyMonths > 0 && roundDays(plan, emails.length) > plan.everyMonths * 28) {
    return interpolate(text.problems.overlap, { days: roundDays(plan, emails.length) })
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

export function planSummary(plan: EmailPlan, emails: number, afterLessons = false): string {
  const count =
    emails <= 1 ? text.summary.one : interpolate(text.summary.many, { count: emails, gap: plan.gapDays })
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
  return [
    `${count}, ${when}`,
    interpolate(text.summary.window, { days: plan.windowDays }),
    afterLessons ? text.summary.afterLessons : null,
    recurrence,
  ]
    .filter(Boolean)
    .join(' ')
}

export function planShort(plan: EmailPlan, emails: number): string {
  const count = plural(emails, text.emails)
  const parts = [
    emails > 1 ? `${count}, ${interpolate(text.between, { gap: plural(plan.gapDays, text.days) })}` : count,
  ]
  if (plan.everyMonths > 0) parts.push((text.recurrence[plan.everyMonths] ?? '').toLowerCase())
  return parts.join(' · ')
}

export function audienceSummary(
  audience: TrackAudience,
  board: Pick<EmailBoard, 'teams' | 'positions'>,
): string {
  if (audience.kind === 'everyone') return text.audience.everyone
  if (audience.kind === 'leaders') return text.audience.leaders
  if (audience.kind === 'security_trained') return text.audience.trainedLong
  if (audience.kind === 'people') return `${text.audience.people} (${audience.personIds.length})`
  if (audience.kind === 'newcomers') return text.audience.newcomers
  const names =
    audience.kind === 'teams'
      ? audience.teamIds.map((id) => board.teams.find((team) => team.id === id)?.name ?? id)
      : audience.positionIds.map((id) => board.positions.find((item) => item.id === id)?.title ?? id)
  const label = audience.kind === 'teams' ? text.audience.teams : text.audience.positions
  return `${label}: ${joinWords(names)}`
}

export function moveStep(units: EditorUnit[], unitId: string, stepId: string, by: -1 | 1): EditorUnit[] {
  return units.map((unit) => {
    if (unit.id !== unitId) return unit
    const index = unit.steps.findIndex((step) => step.id === stepId)
    const target = index + by
    if (index < 0 || target < 0 || target >= unit.steps.length) return unit
    const steps = [...unit.steps]
    const [moved] = steps.splice(index, 1)
    if (moved) steps.splice(target, 0, moved)
    return { ...unit, steps }
  })
}

export function removeStep(units: EditorUnit[], stepId: string): EditorUnit[] {
  return units.map((unit) => ({ ...unit, steps: unit.steps.filter((step) => step.id !== stepId) }))
}

export function freeStepId(units: EditorUnit[], base: string): string {
  const taken = new Set(units.flatMap((unit) => unit.steps.map((step) => step.id)))
  let index = 1
  while (taken.has(`${base}-${index}`)) index += 1
  return `${base}-${index}`
}

export function newEmailStep(units: EditorUnit[], type: 'bait' | 'plain', scenarioKeys: string[]): EmailStep {
  const number = units.flatMap((unit) => unit.steps.filter(isEmail)).length + 1
  if (type === 'bait') {
    return {
      id: freeStepId(units, 'bait'),
      kind: 'email',
      title: interpolate(text.step.baitTitle, { number }),
      email: { type: 'bait', scenarioKeys },
    }
  }
  return {
    id: freeStepId(units, 'email'),
    kind: 'email',
    title: interpolate(text.step.plainTitle, { number }),
    email: { type: 'plain', subject: '', body: [] },
  }
}

export function bodyText(body: readonly string[]): string {
  return body.join('\n\n')
}

export function bodyParagraphs(value: string): string[] {
  return value
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
}
