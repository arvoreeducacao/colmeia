import type { z } from 'zod'
import { type ReadSystemId, readerError } from './types.js'

export const READ_TIMEOUT_MS = 20_000
export const MAX_PAGES = 500

export function httpsBase(value: string, name: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${name} is not a valid URL`)
  }
  if (url.protocol !== 'https:') throw new Error(`${name} must be an https URL`)
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

export function sameOrigin(candidate: string, base: string): boolean {
  try {
    return new URL(candidate).origin === new URL(base).origin
  } catch {
    return false
  }
}

export async function getJson<T extends z.ZodType>(input: {
  system: ReadSystemId
  step: string
  url: string
  headers: Record<string, string>
  schema: T
  fetcher: typeof fetch
  timeoutMs?: number
}): Promise<{ data: z.infer<T>; headers: Headers }> {
  const { system, step, url, headers, schema, fetcher } = input
  if (new URL(url).protocol !== 'https:') throw new Error(`${system} ${step} needs an https address`)
  const response = await fetcher(url, {
    method: 'GET',
    headers: { accept: 'application/json', ...headers },
    redirect: 'manual',
    signal: AbortSignal.timeout(input.timeoutMs ?? READ_TIMEOUT_MS),
  })
  if (!response.ok) throw readerError(system, step, response.status)
  const parsed = schema.safeParse(await response.json())
  if (!parsed.success) throw new Error(`${system} ${step} returned an unexpected answer`)
  return { data: parsed.data, headers: response.headers }
}

export function accessHeadersOf(env: NodeJS.ProcessEnv): Record<string, string> {
  const { INTERNAL_ACCESS_CLIENT_ID: id, INTERNAL_ACCESS_CLIENT_SECRET: secret } = env
  return id && secret ? { 'cf-access-client-id': id, 'cf-access-client-secret': secret } : {}
}

export const fullName = (...parts: (string | null | undefined)[]): string | null =>
  parts
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ') || null

export function tooManyPages(system: ReadSystemId, step: string): Error {
  return new Error(`${system} ${step} did not end after ${MAX_PAGES} pages`)
}
