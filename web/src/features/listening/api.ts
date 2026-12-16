import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const listeningApi = '/api/listening'

const statusSchema = z.enum(['received', 'in_review', 'closed'])
export type ReportStatus = z.infer<typeof statusSchema>

const channelSchema = z.enum(['slack', 'web'])
export type ReportChannel = z.infer<typeof channelSchema>

const authorSchema = z.enum(['reporter', 'recipient'])

const personBriefSchema = z.object({ id: z.string(), name: z.string() })
export type PersonBrief = z.infer<typeof personBriefSchema>

export const reportSummarySchema = z.object({
  id: z.string(),
  protocol: z.string(),
  channel: channelSchema,
  identified: z.boolean(),
  status: statusSchema,
  receivedOn: z.string(),
  closedAt: z.string().nullable(),
  messages: z.number().int(),
  lastMessageAt: z.string().nullable(),
  lastMessageFrom: authorSchema.nullable(),
})
export type ReportSummary = z.infer<typeof reportSummarySchema>

const reportListSchema = z.array(reportSummarySchema)

export const reportsPath = `${listeningApi}/reports`

const dev = import.meta.env.DEV
const examples = () => import('./example-data.js')

export function loadReports(signal: AbortSignal): Promise<ReportSummary[]> {
  return fetchJsonOr(reportsPath, reportListSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleReports() : undefined,
  })
}
