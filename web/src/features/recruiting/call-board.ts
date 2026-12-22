import { interpolate } from '../../i18n/format.js'
import type { Status } from '../../ui/status-dot.js'
import type { CallBoardRow } from './api/schemas.js'
import { formatDay } from './format.js'
import { messages } from './messages.js'
import { trialCallsPath } from './sales-call.js'

const text = messages.callBoard

export const callStateDots: Record<CallBoardRow['state'], Status> = {
  done: 'ok',
  in_progress: 'agent',
  invited: 'idle',
  expired: 'warn',
  failed: 'risk',
}

export type CallOpening = { id: string; title: string }

export function openingsOf(rows: readonly CallBoardRow[]): CallOpening[] {
  return [...new Map(rows.map((row) => [row.openingId, row.openingTitle]))].map(([id, title]) => ({
    id,
    title,
  }))
}

export function rowsOfOpening(rows: readonly CallBoardRow[], openingId: string): CallBoardRow[] {
  return rows
    .filter((row) => row.openingId === openingId)
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.stepsDone - a.stepsDone)
}

export function callStateLabel(row: CallBoardRow): string {
  return interpolate(text.states[row.state], {
    day: formatDay(row.state === 'done' ? (row.completedAt ?? row.invitedAt) : row.expiresAt),
    done: row.stepsDone,
    steps: row.steps,
  })
}

export const canRenewLink = (row: CallBoardRow) => row.state !== 'done' && row.decision === 'open'

export function callColumnTitles(rows: readonly CallBoardRow[]): string[] {
  const count = Math.max(0, ...rows.map((row) => row.calls.length))
  return Array.from({ length: count }, (_, index) => {
    const titles = new Set(rows.flatMap((row) => row.calls[index]?.title ?? []))
    const [only] = titles
    return titles.size === 1 && only ? only : interpolate(text.columns.call, { number: index + 1 })
  })
}

export function callRowPath(row: CallBoardRow): string {
  return row.stepsDone > 0 || row.state === 'done'
    ? trialCallsPath(row.openingId, row.applicationId, row.trialId)
    : `/openings/${row.openingId}/applications/${row.applicationId}`
}
