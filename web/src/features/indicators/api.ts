import { z } from 'zod'
import { type Finding, findingSchema, insightsSchema } from '../../../../src/insights/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'

export type {
  Finding,
  HiringPace,
  Indicators,
  Insights,
  Note,
  OpeningFunnel,
} from '../../../../src/insights/model.js'

export const insightsPath = '/api/insights'

const dev = import.meta.env.DEV

export const readsIndicators = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const loadInsights = (signal: AbortSignal) =>
  fetchJsonOr(insightsPath, insightsSchema, {
    signal,
    fallback: dev ? async () => (await import('./example.js')).exampleInsights() : undefined,
  })

export class InsightsRequestError extends Error {
  constructor(readonly status: number) {
    super(`insights request failed with ${status}`)
  }
}

export type FindingMove = 'approve' | 'dismiss' | 'undo'

export async function decideFinding(
  id: string,
  move: FindingMove,
  message?: string,
  fetcher: typeof fetch = fetch,
): Promise<Finding> {
  const response = await fetcher(`${insightsPath}/findings/${encodeURIComponent(id)}/${move}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(move === 'approve' && message !== undefined ? { message } : {}),
  })
  if (!response.ok) {
    if (dev && response.status === 404) {
      const example = await import('./example.js')
      return example.exampleDecision(id, move, message)
    }
    throw new InsightsRequestError(response.status)
  }
  return findingSchema.parse(z.unknown().parse(await response.json()))
}
