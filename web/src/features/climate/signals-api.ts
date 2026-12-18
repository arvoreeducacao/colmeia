import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

const dev = import.meta.env.DEV

export const signalsPath = '/api/pulse/signals'

export const signalSources = ['survey', 'checkin', 'conversations', 'slack'] as const
export type SignalSource = (typeof signalSources)[number]

const signalSchema = z.object({
  source: z.enum(['survey', 'checkin', 'conversations']),
  topic: z.string(),
  current: z.number(),
  previous: z.number().nullable(),
  answers: z.number().int(),
})
export type Signal = z.infer<typeof signalSchema>

export const groupReadingSchema = z.object({
  id: z.string(),
  key: z.string(),
  teamName: z.string().nullable(),
  people: z.number().int(),
  direction: z.enum(['better', 'steady', 'worse']),
  signals: z.array(signalSchema),
  themes: z.array(z.string()),
  summary: z.string(),
  action: z.string(),
  leader: z.object({ id: z.string(), name: z.string() }).nullable(),
  message: z.string().nullable(),
  status: z.enum(['proposed', 'informed', 'approved', 'dismissed']),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  sent: z.boolean().nullable(),
})
export type GroupReading = z.infer<typeof groupReadingSchema>

export const signalsSchema = z.object({
  enabled: z.boolean(),
  sources: z.array(z.object({ source: z.enum(signalSources), connected: z.boolean() })),
  reading: z.object({ id: z.string(), week: z.string(), groups: z.array(groupReadingSchema) }).nullable(),
})
export type ClimateSignals = z.infer<typeof signalsSchema>

export type GroupMove = 'approve' | 'dismiss' | 'undo'

export const loadSignals = (signal: AbortSignal) =>
  fetchJsonOr(signalsPath, signalsSchema, {
    signal,
    fallback: dev ? async () => (await import('./signals-example.js')).exampleSignals() : undefined,
  })

export async function decideGroup(
  id: string,
  move: GroupMove,
  message?: string,
  fetcher: typeof fetch = fetch,
): Promise<GroupReading> {
  const response = await fetcher(`${signalsPath}/groups/${encodeURIComponent(id)}/${move}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(move === 'approve' && message !== undefined ? { message } : {}),
  })
  if (!response.ok) {
    if (dev && response.status === 404)
      return (await import('./signals-example.js')).exampleDecision(id, move, message)
    throw new Error(`could not ${move} the group`)
  }
  return groupReadingSchema.parse(await response.json())
}
