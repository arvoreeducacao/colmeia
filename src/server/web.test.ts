import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { mountWeb } from './web.js'

function webApp() {
  const root = mkdtempSync(join(tmpdir(), 'colmeia-web-'))
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, 'index.html'), '<div id="root"></div>')
  writeFileSync(join(root, 'assets', 'index-abc.js'), 'export {}')
  const app = new Hono()
  mountWeb(app, root)
  return app
}

describe('web', () => {
  it('serves a built asset with a long immutable cache', async () => {
    const response = await webApp().request('/assets/index-abc.js')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('javascript')
    expect(response.headers.get('cache-control')).toContain('immutable')
  })

  it('answers 404 without caching for an asset that is not in this build', async () => {
    const response = await webApp().request('/assets/index-old.js')
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).not.toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('serves the app page for a screen route and asks the browser to revalidate it', async () => {
    const response = await webApp().request('/admissions/123')
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('id="root"')
    expect(response.headers.get('cache-control')).toBe('no-cache')
  })
})
