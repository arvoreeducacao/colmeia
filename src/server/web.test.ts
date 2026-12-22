import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { arvoreTheme } from '../theme/index.js'
import { themedPages } from '../theme/page.js'
import { themedPaths } from './app.js'
import { mountWeb } from './web.js'

function webApp(themed = false) {
  const root = mkdtempSync(join(tmpdir(), 'colmeia-web-'))
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, 'index.html'), '<html><head></head><body><div id="root"></div></body></html>')
  writeFileSync(join(root, 'assets', 'index-abc.js'), 'export {}')
  const app = new Hono()
  if (themed)
    for (const path of themedPaths)
      app.use(
        path,
        themedPages(async () => arvoreTheme),
      )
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

  it.each(['/careers', '/careers/sdr', '/careers/sdr/apply'])(
    'gives the public page %s the saved brand',
    async (path) => {
      const html = await (await webApp(true).request(path)).text()
      expect(html).toContain('<style id="org-theme">')
      expect(html).toContain('--brand-on-action: #053B4B;')
    },
  )

  it('keeps other sites from framing the internal screens', async () => {
    const response = await webApp().request('/people')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('leaves the public careers page as it was', async () => {
    const response = await webApp().request('/careers/sdr')
    expect(response.headers.get('x-frame-options')).toBe(null)
  })

  it('keeps the internal screens on the app palette', async () => {
    const html = await (await webApp(true).request('/people')).text()
    expect(html).not.toContain('org-theme')
  })
})
