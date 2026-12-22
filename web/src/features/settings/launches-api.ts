import { z } from 'zod'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'

export const launchesApi = '/api/launches'

export const launchKeys = [
  'one_on_one_nudges',
  'feedback_confirmation',
  'peer_feedback',
  'weekly_checkin',
  'climate_signals',
  'slack_direct_climate',
] as const
export type LaunchKey = (typeof launchKeys)[number]

const launchSchema = z.object({
  key: z.enum(launchKeys),
  enabled: z.boolean(),
  changedBy: z.string().nullable(),
  changedAt: z.string().nullable(),
})
export type Launch = z.infer<typeof launchSchema>

const listSchema = z.object({ launches: z.array(launchSchema) })

const dev = import.meta.env.DEV

export const exampleLaunches = (): Launch[] => [
  { key: 'one_on_one_nudges', enabled: true, changedBy: 'p-lia', changedAt: '2026-11-03T13:00:00.000Z' },
  { key: 'feedback_confirmation', enabled: true, changedBy: null, changedAt: null },
  { key: 'peer_feedback', enabled: false, changedBy: null, changedAt: null },
  { key: 'weekly_checkin', enabled: false, changedBy: null, changedAt: null },
  { key: 'climate_signals', enabled: false, changedBy: null, changedAt: null },
  { key: 'slack_direct_climate', enabled: true, changedBy: null, changedAt: null },
]

export async function loadLaunches(signal: AbortSignal): Promise<Launch[]> {
  const list = await fetchJsonOr(launchesApi, listSchema, {
    signal,
    fallback: dev ? () => ({ launches: exampleLaunches() }) : undefined,
  })
  return list.launches
}

export async function setLaunch(key: LaunchKey, enabled: boolean, fetcher: typeof fetch = fetch) {
  const list = await fetchJson(
    `${launchesApi}/${key}`,
    listSchema,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled }) },
    fetcher,
  )
  return list.launches
}
