import { describe, expect, it } from 'vitest'
import { createAccessModule } from '../access/index.js'
import { createPhotoRoutes } from '../accounts/photos.js'
import type { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import type { CoreStore } from '../core/store.js'
import type { TimelineEvent } from '../core/types.js'
import { createDirectoryLookupRoutes } from '../directory/routes.js'
import { createLearningModule } from '../learning/index.js'
import { createInMemoryOAuthStore } from '../mcp/index.js'
import { createTimeModule, loadTimeConfig } from '../time/index.js'
import { createApp, webBuildOf } from './app.js'

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
  roleGrants: {},
}

function mountedApp(overrides: Partial<Config> = {}, directoryKey: string | null = null) {
  const people = {
    listPeople: async () => [],
    listPositions: async () => [],
    reportingLines: async () => new Map<string, string | null>(),
  }
  const timeline = {
    appendEvent: async (event: Omit<TimelineEvent, 'id'>) => ({ ...event, id: 'event' }) as TimelineEvent,
  }
  const sessions = { viewer: async () => undefined } as unknown as SessionStore
  return createApp({
    config: { ...config, ...overrides },
    core: {} as CoreStore,
    mcp: { store: createInMemoryOAuthStore() },
    sessions,
    time: createTimeModule({ config: loadTimeConfig({}), people, timeline }),
    access: createAccessModule({ people, timeline }),
    photos: createPhotoRoutes({
      people: { getPerson: async () => undefined },
      photos: { photoUrlOf: () => null },
    }),
    learning: createLearningModule({ people, timeline }),
    directoryLookup: createDirectoryLookupRoutes({
      source: { listPeople: async () => [], listTeams: async () => [] },
      apiKey: directoryKey,
      log: { log: () => undefined },
    }),
  })
}

describe('app', () => {
  it('holds the health check while the app warms up', async () => {
    let warm = false
    const app = createApp(undefined, () => warm)
    expect((await app.request('/healthz')).status).toBe(503)
    warm = true
    expect((await app.request('/healthz')).status).toBe(200)
  })

  it('answers the health check', async () => {
    const response = await createApp().request('/healthz')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
  })

  it.each(['/api/time', '/api/access', '/api/learning', '/api/people'])(
    'mounts %s behind the session',
    async (path) => {
      const response = await mountedApp().request(`${path}/anything`)
      expect(response.status).toBe(401)
    },
  )

  it('serves MCP behind a token when sign-in is configured', async () => {
    const app = mountedApp()
    const mcp = await app.request('/mcp', { method: 'POST', body: '{}' })
    expect(mcp.status).toBe(401)
    const metadata = await app.request('/.well-known/oauth-authorization-server')
    expect(await metadata.json()).toMatchObject({ issuer: 'https://people.example.com' })
  })

  it('leaves MCP off without the sign-in', async () => {
    const app = mountedApp({ sessionSecret: undefined })
    expect((await app.request('/mcp', { method: 'POST', body: '{}' })).status).toBe(404)
  })

  it('serves the phishing landing without a session', async () => {
    const response = await mountedApp().request('/public/phishing/unknown-token-0000')
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('text/html')
  })
})

describe('web build', () => {
  it('reads the build of the web app from its index page', () => {
    expect(webBuildOf('<script type="module" crossorigin src="/assets/index-DNGQk5MA.js"></script>')).toBe(
      'DNGQk5MA',
    )
    expect(webBuildOf('<script type="module" src="/src/main.tsx"></script>')).toBe(null)
  })
})

describe('directory lookup', () => {
  it('serves the lookup with its key and no session', async () => {
    const app = mountedApp({}, 'read-1')
    const lookup = await app.request('/internal/polen/people?email=nobody@example.com', {
      headers: { 'x-api-key': 'read-1' },
    })
    expect(lookup.status).toBe(200)
    expect(await lookup.json()).toEqual({ person: null, reports: [] })
    expect((await app.request('/internal/polen/people?email=nobody@example.com')).status).toBe(401)
  })
})
