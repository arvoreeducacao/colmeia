import type { z } from 'zod'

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
  if (!response.ok) throw new ApiError(response.status, path)
  return schema.parse(await response.json())
}
