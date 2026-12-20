import { interpolate, plural } from '../../i18n/format.js'
import type { PendingCard, TimeOffFailure } from './api.js'
import { dayMonth, rangeEnds } from './format.js'
import { messages } from './messages.js'

const t = messages.timeOff

export type Decision =
  | { type: 'approve'; label: string; primary: boolean; dates?: { startDate: string; endDate: string } }
  | { type: 'decline'; label: string; primary: false }

export function decisions(card: PendingCard): Decision[] {
  if (!card.canDecide) return []
  const decline: Decision = { type: 'decline', label: t.decline, primary: false }
  if (card.suggestion && card.check.shortDays.length > 0) {
    return [
      {
        type: 'approve',
        primary: true,
        label: interpolate(t.approveOn, rangeEnds(card.suggestion.startDate, card.suggestion.endDate)),
        dates: card.suggestion,
      },
      { type: 'approve', primary: false, label: t.asAsked },
      decline,
    ]
  }
  return [{ type: 'approve', primary: true, label: t.approve }, decline]
}

export type CardLine = { tone: 'ok' | 'warn' | 'info'; text: string }

export function cardLines(card: PendingCard): CardLine[] {
  const lines: CardLine[] = card.cltIssues.map((issue) => ({ tone: 'warn', text: t.cltIssues[issue] }))
  const { shortDays, minimum, lowestPresent } = card.check
  const first = shortDays[0]
  const last = shortDays[shortDays.length - 1]
  if (first && last && minimum !== null) {
    const people = plural(Math.min(...shortDays.map((day) => day.present)), t.people)
    lines.push({
      tone: 'warn',
      text:
        first.date === last.date
          ? interpolate(t.shortOne, { date: dayMonth(first.date), people, minimum })
          : interpolate(t.short, { ...rangeEnds(first.date, last.date), people, minimum }),
    })
  } else if (lowestPresent === 0) {
    lines.push({ tone: 'info', text: t.nobodyLeft })
  } else if (lowestPresent !== null) {
    lines.push({
      tone: 'ok',
      text: interpolate(minimum === null ? t.fitsWithoutMinimum : t.fits, {
        people: plural(lowestPresent, t.people),
      }),
    })
  }
  if (card.estimatedBalance) lines.push({ tone: 'info', text: t.estimatedCard })
  if (card.suggestion && shortDays.length > 0) {
    lines.push({
      tone: 'info',
      text: interpolate(t.suggestion, rangeEnds(card.suggestion.startDate, card.suggestion.endDate)),
    })
  }
  return lines
}

export function failureMessage(failure: TimeOffFailure): string {
  if (failure.error === 'clt_rules' && failure.issues?.length) {
    return failure.issues.map((issue) => t.cltIssues[issue]).join(' ')
  }
  const known: Record<string, string> = messages.form.errors
  return known[failure.error] ?? messages.form.errors.unknown
}
