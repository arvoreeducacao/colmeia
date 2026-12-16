import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AuthEnv } from '../../auth/middleware.js'
import type { Viewer } from '../../core/types.js'
import { bundleLimits } from './bundle.js'
import { createPagesModule } from './index.js'
import { buildZip, pngBytes } from './testing.js'

const gente: Viewer = { personId: '00000000-0000-4000-8000-000000000001', roles: ['employee', 'people_team'] }
const employee: Viewer = { personId: '00000000-0000-4000-8000-000000000002', roles: ['employee'] }
const people = {
  async getPerson(id: string) {
    return id === gente.personId ? { name: 'Pessoa Exemplo', preferredName: 'Pessoa' } : undefined
  },
}

function setup() {
  const pages = createPagesModule({ people, now: () => new Date('2026-12-15T12:00:00Z') })
  const as = (viewer: Viewer) => {
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', viewer)
      await next()
    })
    app.route('/', pages.routes)
    return app
  }
  const send = (viewer: Viewer, path: string, body?: unknown) =>
    as(viewer).request(
      path,
      body === undefined
        ? {}
        : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } },
    )
  const upload = (viewer: Viewer, path: string, body: Uint8Array, type = 'application/zip') =>
    as(viewer).request(path, { method: 'POST', body, headers: { 'Content-Type': type } })
  return { pages, send, upload }
}

const zipPage = buildZip([
  {
    name: 'index.html',
    data: '<!doctype html><html><head><link rel="stylesheet" href="site.css"></head><body><h1 onclick="x()">{{headline}}</h1><script>alert(1)</script><img src="logo.png" alt="Logo"></body></html>',
  },
  { name: 'site.css', data: 'h1 { color: #222; }' },
  { name: 'logo.png', data: pngBytes },
  { name: 'notes.png', data: pngBytes },
])

describe('pages api', () => {
  it('lists every page with its kind and no versions yet', async () => {
    const { send } = setup()
    const body = await (await send(gente, '/')).json()
    expect(body.persistent).toBe(false)
    expect(body.pages.map((page: { page: string; kind: string }) => `${page.page}:${page.kind}`)).toEqual([
      'careers:public',
      'opening:public',
      'feedback:message',
      'offer:message',
      'invite:message',
    ])
  })

  it('refuses anyone outside the people team', async () => {
    const { send } = setup()
    expect((await send(employee, '/')).status).toBe(403)
    expect((await send(employee, '/careers/versions', { html: '<p>x</p>', css: '' })).status).toBe(403)
  })

  it('saves a cleaned version, publishes it and shows who wrote it', async () => {
    const { send } = setup()
    const saved = await send(gente, '/careers/versions', { html: '<h1 onclick="x()">Oi</h1>', css: 'h1{}' })
    expect(saved.status).toBe(201)
    expect(await saved.json()).toMatchObject({
      version: { number: 1, html: '<h1>Oi</h1>' },
      removed: ['event_handler'],
    })
    expect((await send(gente, '/careers/publish', { version: 1 })).status).toBe(200)
    const detail = await (await send(gente, '/careers')).json()
    expect(detail).toMatchObject({
      publishedVersion: 1,
      versions: [
        { number: 1, published: true, createdBy: { name: 'Pessoa' }, createdAt: '2026-12-15T12:00:00.000Z' },
      ],
    })
    expect(await (await send(gente, '/careers/versions/1')).json()).toMatchObject({
      html: '<h1>Oi</h1>',
      css: 'h1{}',
    })
  })

  it('previews the cleanup without saving', async () => {
    const { send } = setup()
    const body = await (await send(gente, '/clean', { html: '<script>x</script><p>a</p>', css: '' })).json()
    expect(body).toEqual({ html: '<p>a</p>', css: '', removed: ['script'] })
    expect((await (await send(gente, '/careers')).json()).versions).toEqual([])
  })

  it('answers unknown pages, unknown versions, bad input and broken templates', async () => {
    const { send } = setup()
    expect((await send(gente, '/nope')).status).toBe(404)
    expect((await send(gente, '/careers/versions/9')).status).toBe(404)
    expect((await send(gente, '/careers/publish', { version: 3 })).status).toBe(404)
    expect((await send(gente, '/careers/versions', { html: 1 })).status).toBe(400)
    const broken = await send(gente, '/careers/versions', { html: '{{#openings}}', css: '' })
    expect(broken.status).toBe(422)
    expect((await broken.json()).error).toBe('template_syntax')
  })
})

describe('zip upload', () => {
  it('creates a version through the same flow as the JSON route, cleaned and ready to publish', async () => {
    const { pages, send, upload } = setup()
    await send(gente, '/careers/versions', { html: '<p>um</p>', css: '' })
    const response = await upload(gente, '/careers/versions', zipPage)
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.version).toMatchObject({ page: 'careers', number: 2, css: 'h1 { color: #222; }' })
    expect(body.version.html).toMatch(
      /^<h1>\{\{headline\}\}<\/h1><img src="data:image\/png;base64,[^"]+" alt="Logo" \/>$/,
    )
    expect(body.removed).toEqual(expect.arrayContaining(['script', 'event_handler']))
    expect(body.files).toEqual({ used: ['index.html', 'site.css', 'logo.png'], ignored: ['notes.png'] })
    expect((await send(gente, '/careers/publish', { version: 2 })).status).toBe(200)
    expect((await (await pages.publicRoutes.request('/careers')).json()).version).toBe(2)
  })

  it('accepts the zip type Windows sends', async () => {
    const { upload } = setup()
    expect((await upload(gente, '/feedback/versions', zipPage, 'application/x-zip-compressed')).status).toBe(
      201,
    )
  })

  it('answers why a zip is refused, and keeps the versions as they were', async () => {
    const { send, upload } = setup()
    const refused = await upload(
      gente,
      '/careers/versions',
      buildZip([
        { name: 'index.html', data: '<p>x</p>' },
        { name: 'app.js', data: 'alert(1)' },
      ]),
    )
    expect(refused.status).toBe(422)
    expect(await refused.json()).toEqual({ error: 'invalid_bundle', reason: 'file_type', files: ['app.js'] })
    const broken = await upload(
      gente,
      '/careers/versions',
      buildZip([{ name: 'index.html', data: '{{#openings}}' }]),
    )
    expect((await broken.json()).error).toBe('template_syntax')
    expect((await (await send(gente, '/careers')).json()).versions).toEqual([])
  })

  it('refuses anyone outside the people team and a body over the zip limit', async () => {
    const { upload } = setup()
    expect((await upload(employee, '/careers/versions', zipPage)).status).toBe(403)
    const tooBig = await upload(gente, '/careers/versions', new Uint8Array(bundleLimits.zipBytes + 1))
    expect(tooBig.status).toBe(413)
  })
})

describe('public pages', () => {
  it('serves only the published version of a public page', async () => {
    const { pages, send } = setup()
    expect((await pages.publicRoutes.request('/careers')).status).toBe(404)
    await send(gente, '/careers/versions', { html: '<p>um</p>', css: '' })
    await send(gente, '/careers/versions', { html: '<p>dois</p>', css: '' })
    await send(gente, '/careers/publish', { version: 1 })
    const response = await pages.publicRoutes.request('/careers')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
    expect(await response.json()).toEqual({ html: '<p>um</p>', css: '', version: 1 })
  })

  it('never serves a message template publicly, and hands it to the sender', async () => {
    const { pages, send } = setup()
    await send(gente, '/feedback/versions', { html: '<p>Oi, {{candidateName}}</p>', css: '' })
    await send(gente, '/feedback/publish', { version: 1 })
    expect((await pages.publicRoutes.request('/feedback')).status).toBe(404)
    expect(await pages.service.messageTemplate('feedback')).toEqual({
      html: '<p>Oi, {{candidateName}}</p>',
      css: '',
    })
    expect(await pages.service.messageTemplate('careers')).toBeNull()
  })
})
