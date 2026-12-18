import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAccessModule } from '../access/index.js'
import type { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import type { CoreStore } from '../core/store.js'
import type { TimelineEvent } from '../core/types.js'
import { createLearningModule } from '../learning/index.js'
import { createInMemoryOAuthStore } from '../mcp/index.js'
import { createTimeModule, loadTimeConfig } from '../time/index.js'
import { createApp } from './app.js'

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

function mountedApp(overrides: Partial<Config> = {}) {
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
    learning: createLearningModule({ people, timeline }),
  })
}

describe('app', () => {
  it('answers the health check', async () => {
    const response = await createApp().request('/healthz')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
  })

  it.each(['/api/time', '/api/access', '/api/learning'])('mounts %s behind the session', async (path) => {
    const response = await mountedApp().request(`${path}/anything`)
    expect(response.status).toBe(401)
  })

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
  const root = mkdtempSync(join(tmpdir(), 'colmeia-web-'))
  const previous = process.cwd()

  beforeAll(() => {
    mkdirSync(join(root, 'dist/web/assets'), { recursive: true })
    writeFileSync(
      join(root, 'dist/web/index.html'),
      '<!doctype html><script src="/assets/index-new.js"></script>',
    )
    writeFileSync(join(root, 'dist/web/assets/index-new.js'), 'console.log(1)')
    process.chdir(root)
  })

  afterAll(() => {
    process.chdir(previous)
    rmSync(root, { recursive: true, force: true })
  })

  it('serves the page on any screen and asks the browser to check it again', async () => {
    const response = await createApp().request('/access')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(await response.text()).toContain('/assets/index-new.js')
  })

  it('serves a built asset', async () => {
    const response = await createApp().request('/assets/index-new.js')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('javascript')
  })

  it('answers a missing asset with a 404 that is never cached, not with the page', async () => {
    const response = await createApp().request('/assets/index-old.js')
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('content-type')).not.toContain('text/html')
  })
})
