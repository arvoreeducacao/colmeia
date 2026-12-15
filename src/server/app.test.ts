import { describe, expect, it } from 'vitest'
import { createAccessModule } from '../access/index.js'
import type { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import type { CoreStore } from '../core/store.js'
import type { TimelineEvent } from '../core/types.js'
import { createLearningModule } from '../learning/index.js'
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

function mountedApp() {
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
    config,
    core: {} as CoreStore,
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

  it('serves the phishing landing without a session', async () => {
    const response = await mountedApp().request('/public/phishing/unknown-token-0000')
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('text/html')
  })
})
