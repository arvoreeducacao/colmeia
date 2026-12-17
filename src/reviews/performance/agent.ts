import { addDays } from '../../flows/model.js'
import { daysBetween } from '../probation/model.js'
import { type Cell, type Level, levels } from './model.js'

export const FIRST_CYCLE_LOOKBACK_DAYS = 60
export const SIGN_DAYS = 21
export const CALIBRATION_DAYS = 7
export const CONVERSATION_DAYS = 14
export const PROPOSE_BEFORE_END_DAYS = 14
export const CHASE_BEFORE_SIGN_DAYS = 3
export const CHASE_EVERY_DAYS = 3
export const SKEW_MIN_REVIEWS = 3
export const SKEW_GAP = 0.4

export type ProposedDates = {
  year: number
  periodStart: string
  periodEnd: string
  opensOn: string
  signBy: string
  calibrationOn: string
  conversationsBy: string
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

export function workday(date: string): string {
  const day = weekday(date)
  return day === 6 ? addDays(date, 2) : day === 0 ? addDays(date, 1) : date
}

export function proposeDates(today: string, lastPeriodEnd: string | null): ProposedDates {
  const periodStart = lastPeriodEnd
    ? addDays(lastPeriodEnd, 1)
    : `${addDays(today, -FIRST_CYCLE_LOOKBACK_DAYS).slice(0, 4)}-01-01`
  const year = Number(periodStart.slice(0, 4))
  const periodEnd = `${year}-12-31`
  const ready = addDays(periodEnd, -PROPOSE_BEFORE_END_DAYS)
  const opensOn = today > ready ? today : ready
  const signBy = workday(addDays(opensOn, SIGN_DAYS))
  const calibrationOn = workday(addDays(signBy, CALIBRATION_DAYS))
  const conversationsBy = workday(addDays(calibrationOn, CONVERSATION_DAYS))
  return { year, periodStart, periodEnd, opensOn, signBy, calibrationOn, conversationsBy }
}

export type ChaseKind = 'due' | 'late'

export function chaseKind(today: string, signBy: string, lastChased: string | null): ChaseKind | null {
  if (today < addDays(signBy, -CHASE_BEFORE_SIGN_DAYS)) return null
  if (lastChased && daysBetween(lastChased, today) < CHASE_EVERY_DAYS) return null
  return today > signBy ? 'late' : 'due'
}

export type CalibrationInput = {
  reviewId: string
  reviewerId: string | null
  proposed: Cell
  calibrated: Cell | null
  fromEvidence: Cell | null
  evidence: number
  self?: Cell | null
}

export type CalibrationSuggestion =
  | { kind: 'leader_skew'; reviewerId: string; reviewIds: string[]; cell: Cell | null; share: number }
  | { kind: 'off_evidence'; reviewIds: [string]; proposed: Cell; suggested: Cell }
  | { kind: 'no_evidence'; reviewIds: [string]; proposed: Cell; suggested: Cell }
  | { kind: 'self_gap'; reviewIds: [string]; proposed: Cell; self: Cell }

const step = (level: Level) => levels.indexOf(level)
const sameCell = (a: Cell, b: Cell) => a.performance === b.performance && a.culture === b.culture

const farApart = (a: Cell, b: Cell) => {
  const gaps = [
    Math.abs(step(a.performance) - step(b.performance)),
    Math.abs(step(a.culture) - step(b.culture)),
  ]
  return Math.max(...gaps) >= 2 || gaps.every((gap) => gap >= 1)
}

const extremeShare = (cells: readonly Cell[], level: Level) =>
  cells.length === 0
    ? 0
    : cells.filter((cell) => cell.performance === level || cell.culture === level).length / cells.length

function skewOf(reviewerId: string, rows: readonly CalibrationInput[], others: readonly Cell[]) {
  const cells = rows.map((row) => row.proposed)
  const first = cells[0]
  if (first && cells.every((cell) => sameCell(cell, first))) {
    return {
      kind: 'leader_skew' as const,
      reviewerId,
      reviewIds: rows.map((row) => row.reviewId),
      cell: first,
      share: 1,
    }
  }
  for (const level of ['above', 'below'] as const) {
    const share = extremeShare(cells, level)
    if (share - extremeShare(others, level) >= SKEW_GAP) {
      return {
        kind: 'leader_skew' as const,
        reviewerId,
        reviewIds: rows.map((row) => row.reviewId),
        cell: null,
        share,
      }
    }
  }
  return null
}

export function suggestCalibration(rows: readonly CalibrationInput[]): CalibrationSuggestion[] {
  const open = rows.filter((row) => row.calibrated === null)
  const suggestions: CalibrationSuggestion[] = []
  const byReviewer = new Map<string, CalibrationInput[]>()
  for (const row of rows) {
    if (!row.reviewerId) continue
    byReviewer.set(row.reviewerId, [...(byReviewer.get(row.reviewerId) ?? []), row])
  }
  for (const [reviewerId, theirs] of byReviewer) {
    if (theirs.length < SKEW_MIN_REVIEWS) continue
    const others = rows.filter((row) => row.reviewerId !== reviewerId).map((row) => row.proposed)
    const skew = skewOf(reviewerId, theirs, others)
    if (skew && theirs.some((row) => row.calibrated === null)) suggestions.push(skew)
  }
  for (const row of open) {
    if (row.self && farApart(row.self, row.proposed))
      suggestions.push({
        kind: 'self_gap',
        reviewIds: [row.reviewId],
        proposed: row.proposed,
        self: row.self,
      })
    if (row.evidence === 0) {
      const suggested: Cell = { performance: 'meets', culture: 'meets' }
      if (!sameCell(row.proposed, suggested))
        suggestions.push({
          kind: 'no_evidence',
          reviewIds: [row.reviewId],
          proposed: row.proposed,
          suggested,
        })
      continue
    }
    const from = row.fromEvidence
    if (!from || sameCell(from, row.proposed)) continue
    if (farApart(from, row.proposed))
      suggestions.push({
        kind: 'off_evidence',
        reviewIds: [row.reviewId],
        proposed: row.proposed,
        suggested: from,
      })
  }
  return suggestions
}
