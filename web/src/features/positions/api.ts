import { z } from 'zod'
import {
  type Catalog,
  type CatalogOptions,
  type CleanupGroup,
  type CorrectionReview,
  catalogOptionsSchema,
  catalogSchema,
  cleanupGroupSchema,
  correctionReviewSchema,
  createdSchema,
  duplicateSchema,
  type EffectLine,
  type Effects,
  everyPackage,
  type MergeInput,
  type MergeMember,
  type MergePreview,
  type MergeRecord,
  mergePreviewSchema,
  mergeRecordSchema,
  type Outcome,
  type Placement,
  type PositionEntry,
  placementSchema,
  type SeniorityEntry,
  sameAccess,
  type UndoPreview,
  undoPreviewSchema,
} from '../../../../src/positions/model.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'

export type {
  Catalog,
  CatalogOptions,
  CleanupGroup,
  CorrectionReview,
  EffectLine,
  Effects,
  MergeInput,
  MergeMember,
  MergePreview,
  MergeRecord,
  Outcome,
  Placement,
  PositionEntry,
  SeniorityEntry,
  UndoPreview,
}
export { everyPackage, sameAccess }

export const positionsPath = '/api/positions'

const dev = import.meta.env.DEV
const example = () => import('./example.js')

export const editsPositions = (session: Pick<Session, 'roles'>) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export type EntryKind = 'position' | 'seniority'

export class DuplicateName extends Error {
  constructor(
    readonly existing: { id: string; name: string; archived: boolean; mergedInto?: string | null },
  ) {
    super('duplicate_name')
  }
}

export class NeedsReview extends Error {
  constructor(readonly review: CorrectionReview) {
    super('needs_review')
  }
}

export class MergeChanged extends Error {
  constructor() {
    super('changed')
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

const changedSchema = z.object({ error: z.literal('changed') })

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
    if (changedSchema.safeParse(answer).success) throw new MergeChanged()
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

const mergesPath = `${positionsPath}/merges`
const mergesSchema = z.object({ merges: z.array(mergeRecordSchema) })

export const loadMerges = async (signal: AbortSignal): Promise<MergeRecord[]> =>
  (
    await fetchJsonOr(mergesPath, mergesSchema, {
      signal,
      fallback: dev ? async () => ({ merges: (await example()).exampleMerges() }) : undefined,
    })
  ).merges

export const loadMergePreview = (ids: readonly string[], signal: AbortSignal): Promise<MergePreview> =>
  fetchJsonOr(
    `${mergesPath}/preview?${new URLSearchParams(ids.map((id) => ['id', id]))}`,
    mergePreviewSchema,
    {
      signal,
      fallback: dev ? async () => (await example()).exampleMergePreview() : undefined,
    },
  )

const cleanupSchema = z.object({ groups: z.array(cleanupGroupSchema) })

export const loadCleanup = async (signal: AbortSignal): Promise<CleanupGroup[]> =>
  (
    await fetchJsonOr(`${positionsPath}/cleanup`, cleanupSchema, {
      signal,
      fallback: dev ? async () => ({ groups: (await example()).exampleCleanup() }) : undefined,
    })
  ).groups

export async function mergePositions(input: MergeInput, fetcher: typeof fetch = fetch): Promise<string> {
  return createdSchema.parse(await send('POST', mergesPath, input, fetcher)).id
}

const undoPath = (mergeId: string) => `${mergesPath}/${encodeURIComponent(mergeId)}/undo`

export const loadUndoPreview = (mergeId: string, signal: AbortSignal): Promise<UndoPreview> =>
  fetchJsonOr(undoPath(mergeId), undoPreviewSchema, {
    signal,
    fallback: dev ? async () => (await example()).exampleUndoPreview() : undefined,
  })

export async function undoMerge(mergeId: string, key: string, fetcher: typeof fetch = fetch): Promise<void> {
  await send('POST', undoPath(mergeId), { key }, fetcher)
}
