import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { arvoreTheme, colmeiaTheme } from './index.js'
import { allowOwnFonts, themedPages, withThemeStyle } from './page.js'

describe('themed pages', () => {
  it('puts the organisation style right before the head closes', () => {
    const html = withThemeStyle('<html><head><style>p{}</style></head><body></body></html>', arvoreTheme)
    expect(html).toMatch(
      /<style>p\{\}<\/style><style id="org-theme">[\s\S]*--brand-action: #45D0C1;[\s\S]*<\/style><\/head>/,
    )
    expect(html).not.toContain('prefers-color-scheme')
  })

  it('leaves a page without a head as it is', () => {
    expect(withThemeStyle('<p>oi</p>', arvoreTheme)).toBe('<p>oi</p>')
  })

  it('lets a locked page load the fonts the app serves', () => {
    expect(allowOwnFonts("default-src 'none'; style-src 'unsafe-inline'")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'",
    )
    expect(allowOwnFonts("default-src 'none'; font-src https:")).toBe("default-src 'none'; font-src https:")
    expect(allowOwnFonts("default-src 'self'")).toBe("default-src 'self'")
  })

  it('themes html answers and keeps their headers', async () => {
    const app = new Hono()
    app.use(
      '/public/page/*',
      themedPages(async () => colmeiaTheme),
    )
    app.get('/public/page/form', (c) => {
      c.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
      return c.html('<html><head></head><body>oi</body></html>', 201)
    })
    app.get('/public/page/data', (c) => c.json({ ok: true }))
    const page = await app.request('/public/page/form')
    expect(page.status).toBe(201)
    expect(page.headers.get('content-security-policy')).toContain("font-src 'self'")
    expect(await page.text()).toContain('--brand-action: #334155;')
    const data = await app.request('/public/page/data')
    expect(await data.json()).toEqual({ ok: true })
  })
})
