import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Hono } from 'hono'

const apiPrefixes = ['/api', '/auth', '/mcp', '/oauth', '/.well-known', '/public', '/hooks', '/assets']

export function withStyle(index: string, style: string | null): string {
  if (!style) return index
  return index.replace('</head>', `<style id="org-theme">${style.replaceAll('</', '<\\/')}</style></head>`)
}

export function mountWeb(app: Hono, webRoot: string, appStyle?: () => Promise<string | null>): void {
  if (!existsSync(webRoot)) return
  app.use(
    '/assets/*',
    serveStatic({
      root: relative(process.cwd(), webRoot) || '.',
      onFound: (_path, c) => {
        c.header('cache-control', 'public, max-age=31536000, immutable')
      },
    }),
  )
  const index = readFileSync(join(webRoot, 'index.html'), 'utf8')
  app.get('*', async (c) => {
    const path = c.req.path
    if (apiPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
      c.header('cache-control', 'no-store')
      return c.json({ error: 'not_found' }, 404)
    }
    c.header('cache-control', 'no-cache')
    return c.html(withStyle(index, appStyle ? await appStyle().catch(() => null) : null))
  })
}
