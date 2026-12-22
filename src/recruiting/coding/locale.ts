import { z } from 'zod'

export const codingLocaleSchema = z.enum(['pt', 'en'])
export type CodingLocale = z.infer<typeof codingLocaleSchema>

export const codingLocaleOf = (value: unknown): CodingLocale => (value === 'en' ? 'en' : 'pt')
