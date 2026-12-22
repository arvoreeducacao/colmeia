import { interpolate, plural } from '../../i18n/format.js'
import type { Status } from '../../ui/status-dot.js'
import type { CodingBoard, CodingBoardRow } from './api/schemas.js'
import { liveRoomPath } from './live.js'
import { messages } from './messages.js'

const text = messages.codingBoard
const DAY_MS = 86_400_000

export const boardFilters = ['all', 'live', 'waiting', 'review', 'decided'] as const
export type BoardFilter = (typeof boardFilters)[number]

export const stateDots: Record<CodingBoardRow['state'], Status> = {
  waiting: 'idle',
  live: 'agent',
  review: 'warn',
  decided: 'ok',
  failed: 'risk',
  expired: 'idle',
}

export function rowsOf(rows: readonly CodingBoardRow[], filter: BoardFilter): CodingBoardRow[] {
  return filter === 'all' ? [...rows] : rows.filter((row) => row.state === filter)
}

export function reviewQueue(rows: readonly CodingBoardRow[]): CodingBoardRow[] {
  return rows
    .filter((row) => row.state === 'review' && !row.reviewedByMe)
    .sort((a, b) => (a.finishedAt ?? '').localeCompare(b.finishedAt ?? ''))
}

export function waitingInvites(rows: readonly CodingBoardRow[]): CodingBoardRow[] {
  return rows.filter((row) => row.state === 'waiting').sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
}

export function boardPath(row: CodingBoardRow): string {
  if (row.liveAttemptId) return liveRoomPath(row.liveAttemptId)
  const application = `/openings/${row.openingId}/applications/${row.applicationId}`
  return row.startedAt ? `${application}/coding/${row.trialId}` : application
}

export function stateLabel(row: CodingBoardRow): string {
  return row.state === 'decided' && row.decision ? text.decisions[row.decision] : text.states[row.state]
}

export function expiresIn(row: CodingBoardRow, now: Date): { label: string; soon: boolean } {
  const left = Date.parse(row.expiresAt) - now.getTime()
  if (left <= 0) return { label: text.expired, soon: false }
  if (left < DAY_MS) return { label: text.expiresToday, soon: true }
  return { label: plural(Math.floor(left / DAY_MS), text.expiresIn), soon: false }
}

export function challengeNames(row: Pick<CodingBoardRow, 'challenges'>): string {
  return row.challenges.length ? row.challenges.join(', ') : text.noChallenge
}

export function boardLine(board: CodingBoard): string {
  const review = reviewQueue(board.rows).length
  const live = rowsOf(board.rows, 'live').length
  const parts = [plural(review, text.line.review), plural(live, text.line.live)].filter(Boolean)
  return parts.length ? interpolate(text.line.sentence, { parts: parts.join(text.line.and) }) : text.line.idle
}
