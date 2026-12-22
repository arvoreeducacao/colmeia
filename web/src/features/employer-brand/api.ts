import { z } from 'zod'
import { type Brand, brandSchema, type Terms } from '../../../../src/employer-brand/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'

export type { Brand, Mention, Review, Terms, Theme } from '../../../../src/employer-brand/model.js'

export const brandPath = '/api/employer-brand'

const dev = import.meta.env.DEV

export const managesEmployerBrand = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const loadBrand = (signal: AbortSignal): Promise<Brand> =>
  fetchJsonOr(brandPath, brandSchema, {
    signal,
    fallback: dev ? async () => (await import('./example.js')).exampleBrand() : undefined,
  })

export type BrandChange =
  | { kind: 'read'; id: string; read: boolean }
  | { kind: 'dismiss_mention' | 'dismiss_theme'; id: string; dismissed: boolean }
  | { kind: 'terms'; terms: Terms }
  | { kind: 'search' }

export function requestOf(change: BrandChange): { path: string; method: 'POST' | 'PUT'; body: unknown } {
  switch (change.kind) {
    case 'read':
      return { path: `/reviews/${change.id}/read`, method: 'POST', body: { read: change.read } }
    case 'dismiss_mention':
      return {
        path: `/mentions/${change.id}/dismiss`,
        method: 'POST',
        body: { dismissed: change.dismissed },
      }
    case 'dismiss_theme':
      return { path: `/themes/${change.id}/dismiss`, method: 'POST', body: { dismissed: change.dismissed } }
    case 'terms':
      return { path: '/terms', method: 'PUT', body: change.terms }
    case 'search':
      return { path: '/search', method: 'POST', body: {} }
  }
}

export class BrandRequestError extends Error {
  constructor(readonly status: number) {
    super(`employer brand request failed with ${status}`)
  }
}

export async function changeBrand(change: BrandChange, fetcher: typeof fetch = fetch): Promise<Brand> {
  const { path, method, body } = requestOf(change)
  const response = await fetcher(`${brandPath}${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    if (dev && (response.status === 404 || response.status >= 500))
      return (await import('./example.js')).exampleChange(change)
    throw new BrandRequestError(response.status)
  }
  return brandSchema.parse(z.unknown().parse(await response.json()))
}
