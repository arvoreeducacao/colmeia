import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AuthEnv } from '../auth/middleware.js'
import { inProcessApi } from './api.js'
import { careersTools } from './careers-tools.js'
import { createOAuthRoutes, mcpUrls, type OAuthPeople, type OAuthViewers, viewerFromBearer } from './oauth.js'
import { peopleTools } from './people-tools.js'
import { handleMessages, type McpSession, parseError, protocolVersions } from './protocol.js'
import { recruitingTools } from './recruiting-tools.js'
import type { OAuthStore } from './store.js'
import type { McpPeople, ToolDefinition } from './tools.js'

export { createInMemoryOAuthStore, createPostgresOAuthStore, type OAuthStore } from './store.js'

export const mcpTools: readonly ToolDefinition[] = [...peopleTools, ...recruitingTools, ...careersTools]

export type McpDeps = {
  baseUrl: string
  secret: string
  store: OAuthStore
  sessions: OAuthViewers
  people: McpPeople & OAuthPeople
  api: Hono<AuthEnv>
  now?: () => number
  log?: (line: string) => void
}

const maxBody = 1_000_000

export function createMcpRoutes(deps: McpDeps): Hono {
  const app = new Hono()
  const urls = mcpUrls(deps.baseUrl)
  const origin = new URL(urls.base).origin
  const call = inProcessApi(deps.api)
  const session: McpSession = {
    tools: mcpTools,
    context: (viewer) => ({
      viewer,
      api: (method, path, body) => call(viewer, method, path, body),
      people: deps.people,
      baseUrl: urls.base,
    }),
    log: deps.log ?? ((line) => console.log(line)),
  }

  app.route('/', createOAuthRoutes(deps))

  app.post(
    '/mcp',
    bodyLimit({ maxSize: maxBody, onError: (c) => c.json({ error: 'too_large' }, 413) }),
    async (c) => {
      const requestOrigin = c.req.header('origin')
      if (requestOrigin && requestOrigin !== origin) return c.json({ error: 'forbidden_origin' }, 403)
      const version = c.req.header('mcp-protocol-version')
      if (version && !protocolVersions.some((supported) => supported === version))
        return c.json({ error: 'unsupported_protocol_version' }, 400)
      const auth = await viewerFromBearer(c.req.header('authorization'), deps.store, deps.sessions)
      if ('error' in auth) {
        const invalid = auth.error === 'invalid' ? ', error="invalid_token"' : ''
        c.header('WWW-Authenticate', `Bearer resource_metadata="${urls.resourceMetadata}"${invalid}`)
        return c.json({ error: 'unauthenticated' }, 401)
      }
      let body: unknown
      try {
        body = await c.req.json()
      } catch {
        return c.json(parseError, 400)
      }
      const reply = await handleMessages(session, auth.viewer, body)
      if (reply === null) return c.body(null, 202)
      return c.json(reply)
    },
  )

  app.on(['GET', 'DELETE'], '/mcp', (c) => {
    c.header('Allow', 'POST')
    return c.body(null, 405)
  })

  return app
}
