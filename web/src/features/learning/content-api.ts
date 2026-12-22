import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'
import { learningApi } from './api.js'

const contentSchema = z.object({
  id: z.string(),
  title: z.string(),
  lessons: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      unit: z.string(),
      questions: z.array(
        z.object({
          id: z.string(),
          kind: z.enum(['judge', 'spot', 'choice', 'chat', 'challenge']),
          prompt: z.string(),
        }),
      ),
    }),
  ),
})
export type TrackContent = z.infer<typeof contentSchema>

export const loadTrackContent = (trackId: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/tracks/${encodeURIComponent(trackId)}/content`, contentSchema, { signal })
