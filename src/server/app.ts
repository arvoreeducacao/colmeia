import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'

export function createApp(): Hono {
  const app = new Hono()
  app.get('/healthz', (c) => c.text('ok'))
  const webRoot = join(process.cwd(), 'dist/web')
  if (existsSync(webRoot)) {
    app.use('/assets/*', serveStatic({ root: 'dist/web' }))
    const index = readFileSync(join(webRoot, 'index.html'), 'utf8')
    app.get('*', (c) => {
      const path = c.req.path
      if (['/api', '/auth', '/mcp'].some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
        return c.json({ error: 'not_found' }, 404)
      }
      return c.html(index)
    })
  }
  return app
}
