import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { createExamplePagesClient, createHttpPagesClient, exampleClean, pagesSource } from './pages-client.js'

const version = {
  page: 'careers',
  number: 2,
  html: '<p>x</p>',
  css: '',
  createdBy: 'person-1',
  createdAt: '2026-12-15T12:00:00.000Z',
}

function recorder(responses: Record<string, unknown>) {
  const calls: { url: string; method: string; body: unknown }[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    const body = responses[url]
    return body === undefined
      ? new Response('{}', { status: 404 })
      : new Response(JSON.stringify(body), { status: 200 })
  }) as typeof fetch
  return { calls, fetcher }
}

describe('pages http client', () => {
  it('reads the list, a page and a version', async () => {
    const { calls, fetcher } = recorder({
      '/api/careers/pages': { persistent: true, pages: [] },
      '/api/careers/pages/careers': {
        page: 'careers',
        kind: 'public',
        persistent: true,
        versions: [],
        publishedVersion: null,
      },
      '/api/careers/pages/careers/versions/2': version,
    })
    const client = createHttpPagesClient(fetcher)
    expect((await client.list()).persistent).toBe(true)
    expect((await client.detail('careers')).kind).toBe('public')
    expect((await client.version('careers', 2)).number).toBe(2)
    expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'GET'])
  })

  it('posts the cleanup, the new version and the publish', async () => {
    const { calls, fetcher } = recorder({
      '/api/careers/pages/clean': { html: '<p>x</p>', css: '', removed: ['script'] },
      '/api/careers/pages/careers/versions': { version, removed: [] },
      '/api/careers/pages/careers/publish': { page: 'careers', publishedVersion: 2 },
    })
    const client = createHttpPagesClient(fetcher)
    const source = { html: '<p>x</p><script></script>', css: '' }
    expect((await client.clean(source)).removed).toEqual(['script'])
    expect((await client.save('careers', source)).version.number).toBe(2)
    await client.publish('careers', 2)
    expect(calls).toEqual([
      { url: '/api/careers/pages/clean', method: 'POST', body: source },
      { url: '/api/careers/pages/careers/versions', method: 'POST', body: source },
      { url: '/api/careers/pages/careers/publish', method: 'POST', body: { version: 2 } },
    ])
  })

  it('turns an error answer into ApiError', async () => {
    const client = createHttpPagesClient(recorder({}).fetcher)
    await expect(client.detail('offer')).rejects.toBeInstanceOf(ApiError)
  })
})

describe('example pages client', () => {
  it('numbers versions, publishes one and lists the state', async () => {
    const client = createExamplePagesClient(() => new Date('2026-12-15T12:00:00Z'))
    await client.save('careers', { html: '<p>um</p>', css: '' })
    const saved = await client.save('careers', { html: '<p onclick="x()">dois</p>', css: '' })
    expect(saved).toMatchObject({ version: { number: 2, html: '<p>dois</p>' }, removed: ['event_handler'] })
    await client.publish('careers', 1)
    const detail = await client.detail('careers')
    expect(detail.versions.map((item) => [item.number, item.published])).toEqual([
      [2, false],
      [1, true],
    ])
    const list = await client.list()
    expect(list.pages.find((page) => page.page === 'careers')).toMatchObject({
      publishedVersion: 1,
      latestVersion: 2,
    })
    await expect(client.publish('careers', 9)).rejects.toBeInstanceOf(ApiError)
    await expect(client.version('offer', 1)).rejects.toBeInstanceOf(ApiError)
  })

  it('approximates the server cleanup for scripts, handlers, inline styles and imports', () => {
    expect(
      exampleClean({ html: '<script>x</script><p style="a" onload="b">c</p>', css: '@import url(x); p{}' }),
    ).toEqual({ html: '<p>c</p>', css: ' p{}', removed: ['script', 'event_handler', 'inline_style'] })
  })

  it('uses example data in dev and the api in the build', () => {
    expect(pagesSource(undefined, true).example).toBe(true)
    expect(pagesSource(undefined, false).example).toBe(false)
    expect(pagesSource('live', true).example).toBe(false)
  })
})
