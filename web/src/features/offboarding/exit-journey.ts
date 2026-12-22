import { filesAreSettled, mailIsRouted, payBy } from '../../../../src/offboarding/model.js'
import { RECORD_TALK } from '../../../../src/offboarding/talk-model.js'
import { interpolate } from '../../i18n/format.js'
import type { StepView } from '../admission/api.js'
import { isEmail } from '../admission/emails.js'
import { dayMonth } from '../admission/journeys-view.js'
import { localDate } from '../admission/view.js'
import { cutoffOf, filesOf, mailOf } from './cutoff.js'
import { messages } from './messages.js'

export const exitPhases = ['talk', 'last_day', 'after'] as const
export type ExitPhase = (typeof exitPhases)[number]

const talkKeys: readonly string[] = ['exit', 'conversation']
const talkActions: readonly string[] = ['draft_exit', 'prepare_conversation']
const finished = (step: Pick<StepView, 'status'>) => step.status === 'done' || step.status === 'skipped'

export function exitPhaseOf(step: Pick<StepView, 'key' | 'definition'>): ExitPhase {
  if (talkKeys.includes(step.key) || talkActions.includes(step.definition.action ?? '')) return 'talk'
  return step.definition.day > 0 ? 'after' : 'last_day'
}

export function talkIsSettled(steps: readonly StepView[], accountsElsewhere: boolean): boolean {
  if (steps.some((step) => exitPhaseOf(step) === 'talk' && !finished(step))) return false
  const cutoff = cutoffOf(steps)
  if (!cutoff) return true
  if (cutoff.lines.some((line) => line.state === 'failed' || line.state === 'manual')) return false
  if (accountsElsewhere) return true
  const mail = mailOf(steps)
  const left = filesOf(steps)
  return mail !== null && mailIsRouted(mail) && (left === null || filesAreSettled(left.files))
}

export function currentExitPhase(
  steps: readonly StepView[],
  lastDay: string | null,
  today: string,
  accountsElsewhere = false,
): ExitPhase {
  if (!talkIsSettled(steps, accountsElsewhere)) return 'talk'
  return lastDay && today > lastDay ? 'after' : 'last_day'
}

function talkWhen(steps: readonly StepView[]): string {
  const t = messages.journey.talk
  const talk = steps.find(
    (step) => step.key === 'conversation' || step.definition.action === 'prepare_conversation',
  )
  if (!talk) return t.ask
  if (talk.status === 'skipped') return t.skipped
  if (talk.status !== 'done') return t.open
  const at = cutoffOf(steps)?.confirmedAt
  return at ? interpolate(t.doneOn, { date: dayMonth(localDate(at)) }) : t.done
}

function afterWhen(steps: readonly StepView[], lastDay: string | null): string {
  const t = messages.journey
  if (!lastDay) return t.noDate
  return steps.some((step) => step.definition.action === 'prepare_severance')
    ? interpolate(t.payBy, { date: dayMonth(payBy(lastDay)) })
    : interpolate(t.since, { date: dayMonth(lastDay) })
}

export function exitPhaseDates(
  steps: readonly StepView[],
  lastDay: string | null,
  expected: string | null | undefined = null,
): Record<ExitPhase, string> {
  const t = messages.journey
  return {
    talk: talkWhen(steps),
    last_day: lastDay
      ? interpolate(t.until, { date: dayMonth(lastDay) })
      : expected
        ? interpolate(t.expected, { date: dayMonth(expected) })
        : t.noDate,
    after: afterWhen(steps, lastDay),
  }
}

export const waitingInExit = (steps: readonly StepView[], phase: ExitPhase): number =>
  steps.filter((step) => exitPhaseOf(step) === phase && step.status === 'awaiting_approval' && step.canDecide)
    .length

export const exitEmailRoute = (requestId: string, stepKey: string) =>
  `/offboardings/${encodeURIComponent(requestId)}/emails/${encodeURIComponent(stepKey)}`

export const talkRoute = (requestId: string) => `/offboardings/${encodeURIComponent(requestId)}/talk`

export const isTalkRecord = (step: Pick<StepView, 'definition'>) => step.definition.action === RECORD_TALK

export function exitStepRoute(requestId: string, step: Pick<StepView, 'key' | 'definition'> | null): string {
  if (step && isEmail(step)) return exitEmailRoute(requestId, step.key)
  if (step && isTalkRecord(step)) return talkRoute(requestId)
  return `/offboardings/${requestId}`
}
