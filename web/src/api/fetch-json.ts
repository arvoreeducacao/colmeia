import type { z } from 'zod'
import { BUILD_HEADER, noteServerBuild } from '../app/build.js'
import { noteSessionEnd } from '../session/session-end.js'

export const SESSION_PATH = '/api/me'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`request to ${path} failed with ${status}`)
  }
}

export async function fetchJson<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  init: RequestInit = {},
  fetcher: typeof fetch = fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(path, {
    ...init,
    credentials: 'same-origin',
    headers: { accept: 'application/json', ...init.headers },
  })
  noteServerBuild(response.headers?.get?.(BUILD_HEADER) ?? null)
  if (response.status === 401 && path !== SESSION_PATH) noteSessionEnd()
  if (!response.ok) throw new ApiError(response.status, path)
  return schema.parse(await response.json())
}

export async function fetchJsonOr<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  options: {
    signal?: AbortSignal
    fallback?: () => z.infer<Schema> | Promise<z.infer<Schema>>
    fetcher?: typeof fetch
  },
): Promise<z.infer<Schema>> {
  try {
    return await fetchJson(path, schema, { signal: options.signal }, options.fetcher)
  } catch (error) {
    const refused = error instanceof ApiError && (error.status === 401 || error.status === 403)
    if (options.fallback && !refused && !options.signal?.aborted) return options.fallback()
    throw error
  }
}
