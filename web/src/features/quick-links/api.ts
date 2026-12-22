import {
  type LinkContract,
  type LinkPlace,
  linkContracts,
  linkPlaces,
  type OwnLink,
  type OwnLinks,
  ownLinksSchema,
  type QuickLink,
  type QuickLinkInput,
  quickLinkInputSchema,
  quickLinkSchema,
  quickLinksSchema,
} from '../../../../src/quick-links/model.js'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'

export type { LinkContract, LinkPlace, OwnLink, OwnLinks, QuickLink, QuickLinkInput }
export { linkContracts, linkPlaces, quickLinkInputSchema }

export const quickLinksPath = '/api/quick-links'

const dev = import.meta.env.DEV
const example = () => import('./example.js')

export const loadOwnLinks = (signal: AbortSignal) =>
  fetchJsonOr(`${quickLinksPath}/mine`, ownLinksSchema, {
    signal,
    fallback: dev ? async () => (await example()).exampleOwnLinks() : undefined,
  })

export const loadQuickLinks = async (signal: AbortSignal): Promise<QuickLink[]> =>
  (
    await fetchJsonOr(quickLinksPath, quickLinksSchema, {
      signal,
      fallback: dev ? async () => ({ links: (await example()).exampleLinks() }) : undefined,
    })
  ).links

export function saveQuickLink(
  input: QuickLinkInput,
  id?: string,
  fetcher?: typeof fetch,
): Promise<QuickLink> {
  const path = id ? `${quickLinksPath}/${encodeURIComponent(id)}` : quickLinksPath
  return fetchJson(
    path,
    quickLinkSchema,
    {
      method: id ? 'PUT' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    },
    fetcher,
  )
}

export async function removeQuickLink(id: string, fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher(`${quickLinksPath}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(`link not removed: ${response.status}`)
}
