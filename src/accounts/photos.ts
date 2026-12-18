import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Person } from '../core/types.js'

const ALLOWED_HOST_SUFFIXES = ['googleusercontent.com', 'google.com', 'gstatic.com', 'ggpht.com']
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])
const MAX_REDIRECTS = 3
const personId = z.uuid()

export type PhotoPeople = { getPerson(id: string): Promise<Pick<Person, 'workEmail' | 'status'> | undefined> }

export type PhotoSource = { photoUrlOf(email: string): string | null }

export type PhotoRouteOptions = {
  people: PhotoPeople
  photos: PhotoSource
  fetcher?: typeof fetch
  now?: () => number
  ttlMs?: number
  missTtlMs?: number
  maxBytes?: number
  maxEntries?: number
  timeoutMs?: number
  browserMaxAgeSeconds?: number
}

type Photo = { body: Uint8Array; type: string }

export function isGooglePhotoUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.port) return false
  const authority = url.href.slice('https://'.length).split(/[/?#]/)[0] ?? ''
  if (authority.includes('@')) return false
  const host = url.hostname.toLowerCase()
  return ALLOWED_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) return null
  if (!response.body) return null
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

export function createPhotoFetcher(options: {
  fetcher: typeof fetch
  maxBytes: number
  timeoutMs: number
}): (url: string) => Promise<Photo | null> {
  return async (start) => {
    let url = start
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!isGooglePhotoUrl(url)) return null
      const response = await options.fetcher(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(options.timeoutMs),
      })
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        if (!location) return null
        try {
          url = new URL(location, url).toString()
        } catch {
          return null
        }
        continue
      }
      if (!response.ok) return null
      const type = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
      if (!IMAGE_TYPES.has(type)) return null
      const body = await readCapped(response, options.maxBytes)
      return body ? { body, type } : null
    }
    return null
  }
}

export function createPhotoRoutes(options: PhotoRouteOptions): Hono<AuthEnv> {
  const now = options.now ?? Date.now
  const ttlMs = options.ttlMs ?? 15 * 60_000
  const missTtlMs = options.missTtlMs ?? 60_000
  const maxEntries = options.maxEntries ?? 500
  const browserMaxAge = options.browserMaxAgeSeconds ?? 3600
  const load = createPhotoFetcher({
    fetcher: options.fetcher ?? fetch,
    maxBytes: options.maxBytes ?? 512 * 1024,
    timeoutMs: options.timeoutMs ?? 8000,
  })
  const cache = new Map<string, { photo: Photo | null; expiresAt: number }>()
  const pending = new Map<string, Promise<Photo | null>>()

  async function photoAt(url: string): Promise<Photo | null> {
    const hit = cache.get(url)
    if (hit && hit.expiresAt > now()) return hit.photo
    const running = pending.get(url)
    if (running) return running
    const task = load(url)
      .catch(() => null)
      .then((photo) => {
        cache.delete(url)
        if (cache.size >= maxEntries) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) cache.delete(oldest)
        }
        cache.set(url, { photo, expiresAt: now() + (photo ? ttlMs : missTtlMs) })
        return photo
      })
      .finally(() => pending.delete(url))
    pending.set(url, task)
    return task
  }

  const app = new Hono<AuthEnv>()
  app.get('/:id/photo', async (c) => {
    const id = personId.safeParse(c.req.param('id'))
    if (!id.success) return c.json({ error: 'not_found' }, 404)
    const person = await options.people.getPerson(id.data)
    if (!person || person.status === 'offboarded') return c.json({ error: 'not_found' }, 404)
    const url = options.photos.photoUrlOf(person.workEmail)
    if (!url || !isGooglePhotoUrl(url)) return c.json({ error: 'not_found' }, 404)
    const photo = await photoAt(url)
    if (!photo) return c.json({ error: 'not_found' }, 404)
    return new Response(photo.body, {
      headers: {
        'content-type': photo.type,
        'content-length': String(photo.body.byteLength),
        'cache-control': `private, max-age=${browserMaxAge}`,
        'x-content-type-options': 'nosniff',
      },
    })
  })
  return app
}
