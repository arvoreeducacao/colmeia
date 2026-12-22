import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { SessionEndedBar } from '../shell/shell.js'
import { signInHref, signInPageFor } from './session-end.js'

describe('the end of a session', () => {
  beforeEach(() => vi.resetModules())

  const answer = (status: number) => (async () => new Response('{}', { status })) as unknown as typeof fetch

  it.each([
    ['/api/people', 401, true],
    ['/api/people', 403, false],
    ['/api/me', 401, false],
  ])('a request to %s that answers %i marks the end: %s', async (path, status, ended) => {
    const { fetchJson } = await import('../api/fetch-json.js')
    const { hasSessionEnded } = await import('./session-end.js')
    await expect(fetchJson(path, z.object({}), {}, answer(status))).rejects.toThrow()
    expect(hasSessionEnded()).toBe(ended)
  })

  it('brings the person back to the same page after the sign-in', () => {
    expect(signInHref({ pathname: '/', search: '' })).toBe('/auth/google/start')
    expect(signInHref({ pathname: '/', search: '?auth_error=access_denied' })).toBe('/auth/google/start')
    expect(signInHref({ pathname: '/sign-in', search: '' })).toBe('/auth/google/start')
    expect(signInHref({ pathname: '/decide', search: '?tab=mine' })).toBe(
      '/auth/google/start?return_to=%2Fdecide%3Ftab%3Dmine',
    )
  })

  it('carries the page and the error through the sign-in page', () => {
    expect(signInPageFor({ pathname: '/', search: '' })).toBe('/sign-in')
    expect(signInPageFor({ pathname: '/', search: '?auth_error=oauth_failed' })).toBe(
      '/sign-in?auth_error=oauth_failed',
    )
    const [pathname, query] = signInPageFor({ pathname: '/decide', search: '?tab=mine' }).split('?')
    expect(pathname).toBe('/sign-in')
    expect(signInHref({ pathname: '/sign-in', search: `?${query}` })).toBe(
      '/auth/google/start?return_to=%2Fdecide%3Ftab%3Dmine',
    )
  })

  it('offers the sign-in', () => {
    const html = renderToStaticMarkup(<SessionEndedBar href="/auth/google/start" />)
    expect(html).toContain('sua sessão terminou')
    expect(html).toContain('href="/auth/google/start"')
  })
})
