import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const workAreas = [
  'openings',
  'enter_and_leave',
  'probation',
  'leadership',
  'climate',
  'performance',
] as const
export type WorkArea = (typeof workAreas)[number]

export const workItemSchema = z.object({
  area: z.enum(workAreas),
  agent: z.string(),
  action: z.string(),
  count: z.number().int().positive(),
  lastAt: z.string(),
  subjectRef: z.string().nullable(),
})
export type WorkItem = z.infer<typeof workItemSchema>

export const workSchema = z.object({ since: z.string(), items: z.array(workItemSchema) })
export type Work = z.infer<typeof workSchema>

const dev = import.meta.env.DEV

export const loadWork = (signal: AbortSignal) =>
  fetchJsonOr('/api/agents/work', workSchema, {
    signal,
    fallback: dev ? async () => (await import('./example-work.js')).exampleWork(new Date()) : undefined,
  })
