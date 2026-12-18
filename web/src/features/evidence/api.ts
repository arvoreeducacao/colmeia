import { z } from 'zod'
import { evidenceSources } from '../../../../src/evidence/model.js'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'

export { evidenceSources }
export type EvidenceSourceId = (typeof evidenceSources)[number]

export const evidenceSourcesApi = '/api/evidence-sources'

const sourceList = z.array(z.enum(evidenceSources))

export const evidenceSourcesSchema = z.object({
  available: z.object({
    zumzum: z.boolean(),
    slack: z.boolean(),
    github: z.boolean(),
    propolis: z.boolean(),
  }),
  company: z.object({ sources: sourceList, editable: z.boolean() }),
  team: z.object({ sources: sourceList.nullable(), editable: z.literal(true) }).nullable(),
})
export type EvidenceSourcesView = z.infer<typeof evidenceSourcesSchema>

const dev = import.meta.env.DEV

export function exampleEvidenceSources(): EvidenceSourcesView {
  return {
    available: { zumzum: true, slack: true, github: false, propolis: true },
    company: { sources: [...evidenceSources], editable: true },
    team: { sources: null, editable: true },
  }
}

export function loadEvidenceSources(signal: AbortSignal): Promise<EvidenceSourcesView> {
  return fetchJsonOr(evidenceSourcesApi, evidenceSourcesSchema, {
    signal,
    fallback: dev ? exampleEvidenceSources : undefined,
  })
}

export function saveEvidenceSources(
  scope: 'company' | 'team',
  sources: EvidenceSourceId[] | null,
  fetcher: typeof fetch = fetch,
): Promise<EvidenceSourcesView> {
  return fetchJson(
    `${evidenceSourcesApi}/${scope}`,
    evidenceSourcesSchema,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sources }) },
    fetcher,
  )
}
