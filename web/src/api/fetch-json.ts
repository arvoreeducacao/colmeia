import type { z } from 'zod'
import { BUILD_HEADER, noteServerBuild } from '../app/build.js'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    readonly code: string | null = null,
  ) {
    super(`request to ${path} failed with ${status}`)
  }
}

async function errorCodeOf(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json()
    const code = typeof body === 'object' && body !== null && 'error' in body ? body.error : null
    return typeof code === 'string' ? code : null
  } catch {
    return null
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
  if (!response.ok) throw new ApiError(response.status, path, await errorCodeOf(response))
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
    const unauthorized = error instanceof ApiError && error.status === 401
    if (options.fallback && !unauthorized && !options.signal?.aborted) return options.fallback()
    throw error
  }
}
