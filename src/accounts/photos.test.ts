import { describe, expect, it } from 'vitest'
import { createPhotoRoutes, isGooglePhotoUrl, type PhotoPeople } from './photos.js'

const ANA = '11111111-1111-4111-8111-111111111111'
const BIA = '22222222-2222-4222-8222-222222222222'
const OLD = '33333333-3333-4333-8333-333333333333'
const photoUrl = 'https://lh3.googleusercontent.com/a/ana-photo'
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

const people: PhotoPeople = {
  async getPerson(id) {
    if (id === ANA) return { workEmail: 'ana@example.com', status: 'active' }
    if (id === BIA) return { workEmail: 'bia@example.com', status: 'active' }
    if (id === OLD) return { workEmail: 'ana@example.com', status: 'offboarded' }
    return undefined
  },
}

function withCredentials(address: string): string {
  const url = new URL(address)
  url.username = 'reader'
  return url.toString()
}

function setup(options: { urls?: Record<string, string>; fetcher?: typeof fetch; now?: () => number } = {}) {
  const urls = options.urls ?? { 'ana@example.com': photoUrl }
  const calls: string[] = []
  const fetcher =
    options.fetcher ??
    ((async (input: string | URL | Request) => {
      calls.push(String(input))
      return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } })
    }) as typeof fetch)
  const routes = createPhotoRoutes({
    people,
    photos: { photoUrlOf: (email) => urls[email] ?? null },
    fetcher,
    now: options.now,
  })
  return { routes, calls }
}

describe('photo route', () => {
  it('serves the photo with private cache headers', async () => {
    const { routes } = setup()
    const response = await routes.request(`/${ANA}/photo`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('private, max-age=3600')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(jpeg)
  })

  it('answers 404 for a person without a photo, an unknown id and an offboarded person', async () => {
    const { routes, calls } = setup()
    expect((await routes.request(`/${BIA}/photo`)).status).toBe(404)
    expect((await routes.request('/44444444-4444-4444-8444-444444444444/photo')).status).toBe(404)
    expect((await routes.request('/not-an-id/photo')).status).toBe(404)
    expect((await routes.request(`/${OLD}/photo`)).status).toBe(404)
    expect(calls).toEqual([])
  })

  it('never fetches a URL outside the Google hosts', async () => {
    const urls = [
      'https://evil.example.com/photo.jpg',
      'http://lh3.googleusercontent.com/a/ana',
      'https://googleusercontent.com.evil.example/a/ana',
      withCredentials('https://lh3.googleusercontent.com/a/ana'),
      'https://169.254.169.254/latest/meta-data',
    ]
    for (const url of urls) {
      const { routes, calls } = setup({ urls: { 'ana@example.com': url } })
      expect((await routes.request(`/${ANA}/photo`)).status).toBe(404)
      expect(calls).toEqual([])
    }
  })

  it('checks every redirect against the Google hosts', async () => {
    const seen: string[] = []
    const fetcher = (async (input: string | URL | Request) => {
      seen.push(String(input))
      return new Response(null, { status: 302, headers: { location: 'https://evil.example.com/x.jpg' } })
    }) as typeof fetch
    const { routes } = setup({ fetcher })
    expect((await routes.request(`/${ANA}/photo`)).status).toBe(404)
    expect(seen).toEqual([photoUrl])
  })

  it('follows a redirect that stays on Google', async () => {
    const seen: string[] = []
    const fetcher = (async (input: string | URL | Request) => {
      seen.push(String(input))
      if (seen.length === 1)
        return new Response(null, {
          status: 302,
          headers: { location: 'https://lh4.googleusercontent.com/a/ana-final' },
        })
      return new Response(jpeg, { headers: { 'content-type': 'image/png' } })
    }) as typeof fetch
    const { routes } = setup({ fetcher })
    const response = await routes.request(`/${ANA}/photo`)
    expect(response.status).toBe(200)
    expect(seen).toEqual([photoUrl, 'https://lh4.googleusercontent.com/a/ana-final'])
  })

  it('refuses a body that is not a raster image or is too large', async () => {
    const svg = (async () =>
      new Response('<svg onload="x()"/>', { headers: { 'content-type': 'image/svg+xml' } })) as typeof fetch
    expect((await setup({ fetcher: svg }).routes.request(`/${ANA}/photo`)).status).toBe(404)
    const big = (async () =>
      new Response(new Uint8Array(600 * 1024), { headers: { 'content-type': 'image/jpeg' } })) as typeof fetch
    expect((await setup({ fetcher: big }).routes.request(`/${ANA}/photo`)).status).toBe(404)
  })

  it('answers 404 when Google fails', async () => {
    const down = (async () => new Response('no', { status: 500 })) as typeof fetch
    const broken = (async () => {
      throw new Error('timeout')
    }) as typeof fetch
    expect((await setup({ fetcher: down }).routes.request(`/${ANA}/photo`)).status).toBe(404)
    expect((await setup({ fetcher: broken }).routes.request(`/${ANA}/photo`)).status).toBe(404)
  })

  it('keeps the photo in memory until the time to live ends', async () => {
    let clock = 0
    const { routes, calls } = setup({ now: () => clock })
    await routes.request(`/${ANA}/photo`)
    await routes.request(`/${ANA}/photo`)
    expect(calls).toHaveLength(1)
    clock = 16 * 60_000
    await routes.request(`/${ANA}/photo`)
    expect(calls).toHaveLength(2)
  })
})

describe('google photo hosts', () => {
  it('accepts https on Google domains only', () => {
    expect(isGooglePhotoUrl('https://lh3.googleusercontent.com/a/x')).toBe(true)
    expect(isGooglePhotoUrl('https://www.google.com/s2/photos/private/x')).toBe(true)
    expect(isGooglePhotoUrl('https://notgoogle.com/x')).toBe(false)
    expect(isGooglePhotoUrl('not a url')).toBe(false)
  })
})
