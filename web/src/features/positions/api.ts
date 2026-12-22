import { z } from 'zod'
import {
  type Catalog,
  type CatalogOptions,
  type CorrectionReview,
  catalogOptionsSchema,
  catalogSchema,
  correctionReviewSchema,
  createdSchema,
  duplicateSchema,
  type Effects,
  type Placement,
  type PositionEntry,
  placementSchema,
  type SeniorityEntry,
} from '../../../../src/positions/model.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'

import type { Session } from '../../session/session.js'

export type { Catalog, CatalogOptions, CorrectionReview, Effects, Placement, PositionEntry, SeniorityEntry }

export const positionsPath = '/api/positions'

const dev = import.meta.env.DEV
const example = () => import('./example.js')

export const editsPositions = (session: Pick<Session, 'roles'>) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export type EntryKind = 'position' | 'seniority'

export class DuplicateName extends Error {
  constructor(readonly existing: { id: string; name: string; archived: boolean }) {
    super('duplicate_name')
  }
}

export class NeedsReview extends Error {
  constructor(readonly review: CorrectionReview) {
    super('needs_review')
  }
}

export const loadCatalog = (signal: AbortSignal): Promise<Catalog> =>
  fetchJsonOr(positionsPath, catalogSchema, {
    signal,
    fallback: dev ? async () => (await example()).exampleCatalog() : undefined,
  })

export const loadCatalogOptions = (signal: AbortSignal): Promise<CatalogOptions> =>
  fetchJsonOr(`${positionsPath}/options`, catalogOptionsSchema, {
    signal,
    fallback: dev ? async () => (await example()).exampleOptions() : undefined,
  })

export const loadPlacement = (personId: string, signal: AbortSignal): Promise<Placement> =>
  fetchJsonOr(`${positionsPath}/people/${encodeURIComponent(personId)}`, placementSchema, {
    signal,
    fallback: dev ? async () => ({ positionId: null, seniorityId: null }) : undefined,
  })

async function send(method: string, path: string, body: unknown, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const answer: unknown = await response.json().catch(() => null)
  if (response.ok) return answer
  if (response.status === 409) {
    const duplicate = duplicateSchema.safeParse(answer)
    if (duplicate.success) throw new DuplicateName(duplicate.data.existing)
    const review = correctionReviewSchema.safeParse(answer)
    if (review.success) throw new NeedsReview(review.data)
  }
  throw new ApiError(response.status, path)
}

const basePath = (kind: EntryKind) => (kind === 'position' ? positionsPath : `${positionsPath}/seniorities`)
const nameBody = (kind: EntryKind, name: string) => (kind === 'position' ? { title: name } : { name })

export async function createEntry(
  kind: EntryKind,
  name: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  return createdSchema.parse(await send('POST', basePath(kind), nameBody(kind, name), fetcher)).id
}

export async function renameEntry(
  kind: EntryKind,
  id: string,
  name: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  await send('PUT', `${basePath(kind)}/${encodeURIComponent(id)}`, nameBody(kind, name), fetcher)
}

export async function archiveEntry(
  kind: EntryKind,
  id: string,
  archived: boolean,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  await send('PUT', `${basePath(kind)}/${encodeURIComponent(id)}/archived`, { archived }, fetcher)
}

export async function orderSeniorities(ids: readonly string[], fetcher: typeof fetch = fetch): Promise<void> {
  await send('PUT', `${positionsPath}/seniorities/order`, { ids }, fetcher)
}

export async function correctPlacement(
  personId: string,
  input: Placement & { accepted?: string },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  z.object({ ok: z.literal(true) }).parse(
    await send('PUT', `${positionsPath}/people/${encodeURIComponent(personId)}`, input, fetcher),
  )
}
