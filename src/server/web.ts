import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Hono } from 'hono'
import { appPageHeaders } from './guards.js'

const apiPrefixes = ['/api', '/auth', '/mcp', '/oauth', '/.well-known', '/public', '/hooks', '/assets']

export function mountWeb(app: Hono, webRoot: string): void {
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
  app.get('*', (c) => {
    const path = c.req.path
    if (apiPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
      c.header('cache-control', 'no-store')
      return c.json({ error: 'not_found' }, 404)
    }
    c.header('cache-control', 'no-cache')
    if (path !== '/careers' && !path.startsWith('/careers/'))
      for (const [name, value] of Object.entries(appPageHeaders)) c.header(name, value)
    return c.html(index)
  })
}
