import { describe, expect, it } from 'vitest'
import { buildZip, pngBytes } from '../../../../src/careers/pages/testing.js'
import { ApiError } from '../../api/fetch-json.js'
import {
  createExamplePagesClient,
  createHttpPagesClient,
  exampleClean,
  pagesSource,
  UploadRefused,
} from './pages-client.js'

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

describe('zip upload', () => {
  const zip = buildZip([
    { name: 'site/index.html', data: '<h1>{{headline}}</h1><img src="https://example.com/logo.png" alt="">' },
    { name: 'site/styles.css', data: 'h1 { color: #222; }' },
    { name: 'site/logo.png', data: pngBytes },
  ])

  it('sends the file as a zip to the version route and reads the version it created', async () => {
    const sent: { url: string; type: string | null; size: number }[] = []
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body as Blob
      sent.push({ url: String(input), type: new Headers(init?.headers).get('content-type'), size: body.size })
      return new Response(
        JSON.stringify({ version, removed: [], files: { used: ['index.html'], ignored: [] } }),
        { status: 201 },
      )
    }) as typeof fetch
    const saved = await createHttpPagesClient(fetcher).upload('careers', new Blob([zip]))
    expect(saved.files.used).toEqual(['index.html'])
    expect(sent).toEqual([
      { url: '/api/careers/pages/careers/versions', type: 'application/zip', size: zip.length },
    ])
  })

  it('turns a refusal into the reason and the files', async () => {
    const answer = (status: number, body: unknown) =>
      (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch
    const refused = await createHttpPagesClient(
      answer(422, { error: 'invalid_bundle', reason: 'encoding', files: ['styles.css'] }),
    )
      .upload('careers', new Blob([zip]))
      .catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(UploadRefused)
    expect(refused).toMatchObject({ reason: 'encoding', files: ['styles.css'] })
    await expect(
      createHttpPagesClient(answer(413, { error: 'too_large' })).upload('careers', new Blob([zip])),
    ).rejects.toMatchObject({ reason: 'too_large' })
    await expect(
      createHttpPagesClient(answer(422, { error: 'template_syntax' })).upload('careers', new Blob([zip])),
    ).rejects.toMatchObject({ reason: 'template_syntax' })
    await expect(
      createHttpPagesClient(answer(500, {})).upload('careers', new Blob([zip])),
    ).rejects.toBeInstanceOf(ApiError)
  })

  it('reads the same format with example data, through the same save', async () => {
    const client = createExamplePagesClient(() => new Date('2026-12-15T12:00:00Z'))
    const saved = await client.upload('careers', new Blob([zip]))
    expect(saved.version.number).toBe(1)
    expect(saved.version.css).toBe('h1 { color: #222; }')
    expect(saved.version.html).toMatch(
      /^<h1>\{\{headline\}\}<\/h1><img src="https:\/\/example\.com\/logo\.png"/,
    )
    expect(saved.files).toEqual({ used: ['index.html', 'styles.css'], ignored: ['logo.png'] })
    const refused = await client
      .upload(
        'careers',
        new Blob([
          buildZip([
            { name: 'page.html', data: 'x' },
            { name: 'styles.css', data: 'x' },
          ]),
        ]),
      )
      .catch((error: unknown) => error)
    expect(refused).toMatchObject({ reason: 'missing_index', files: [] })
    expect(client.versions.get('careers')).toHaveLength(1)
  })
})
