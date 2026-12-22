import { describe, expect, it, vi } from 'vitest'
import type { SessionStore } from '../auth/sessions.js'
import { exampleContent, exampleOpenings } from '../careers/fixtures.js'
import { createPublicCareers } from '../careers/index.js'
import { createInMemoryOpenings } from '../careers/openings.js'
import { createPagesModule } from '../careers/pages/index.js'
import { createReviewAlerts } from '../careers/reviews/index.js'
import type { Config } from '../config.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { createApp } from './app.js'

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: { clientId: 'id', clientSecret: 'secret', allowedDomains: ['example.com'], callbackPath: '/cb' },
  roleGrants: {},
}
const peopleTeam: Viewer = {
  personId: '00000000-0000-4000-8000-000000000001',
  roles: ['employee', 'people_team'],
}
const token = 'test-token-with-at-least-32-characters'

function build() {
  const sessions = {
    viewer: vi.fn(async (cookie: string | undefined) => (cookie === 'people-team' ? peopleTeam : null)),
  } as unknown as SessionStore
  const core = { getPerson: async () => undefined } as unknown as CoreStore
  const pages = createPagesModule({ people: core })
  const app = createApp({
    config,
    core,
    sessions,
    careers: {
      page: createPublicCareers({
        openings: createInMemoryOpenings(exampleOpenings),
        env: { CAREERS_CONTENT: JSON.stringify(exampleContent) },
      }),
      reviewAlerts: createReviewAlerts({
        env: {
          CAREERS_REVIEW_INBOUND_TOKEN: token,
          CAREERS_REVIEW_ALERT_WEBHOOK_URL: 'https://hooks.example/x',
        },
        fetch: (async () => new Response('ok')) as unknown as typeof fetch,
      }),
      pages,
    },
  })
  return { app, pages }
}

describe('careers routes in the app', () => {
  it('serves the careers page without sign-in', async () => {
    const response = await build().app.request('/public/careers')
    expect(response.status).toBe(200)
    expect((await response.json()).content.companyName).toBe(exampleContent.companyName)
  })

  it('serves a published page without sign-in and keeps drafts private', async () => {
    const { app } = build()
    expect((await app.request('/public/careers/pages/careers')).status).toBe(404)
    const headers = { 'content-type': 'application/json', cookie: 'colmeia_session=people-team' }
    await app.request('/api/careers/pages/careers/versions', {
      method: 'POST',
      headers,
      body: JSON.stringify({ html: '<p>oi</p>', css: '' }),
    })
    await app.request('/api/careers/pages/careers/publish', {
      method: 'POST',
      headers,
      body: JSON.stringify({ version: 1 }),
    })
    expect(await (await app.request('/public/careers/pages/careers')).json()).toEqual({
      html: '<p>oi</p>',
      css: '',
      version: 1,
    })
  })

  it('asks for sign-in on the pages editor api', async () => {
    expect((await build().app.request('/api/careers/pages')).status).toBe(401)
  })

  it('takes review alert mail with the token only', async () => {
    const { app } = build()
    const post = (authorization: string) =>
      app.request('/public/careers/reviews/inbound', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization },
        body: JSON.stringify({
          messageId: '<m@mail.example>',
          from: 'someone@example.com',
          subject: 'x',
          text: 'x',
          receivedAt: '2026-12-15T12:00:00Z',
        }),
      })
    expect((await post('Bearer wrong')).status).toBe(401)
    expect(await (await post(`Bearer ${token}`)).json()).toEqual({ status: 'ignored' })
  })

  it('leaves the careers routes out when they are not configured', async () => {
    const app = createApp({
      config,
      core: {} as CoreStore,
      sessions: { viewer: async () => null } as unknown as SessionStore,
      careers: { page: null, reviewAlerts: null },
    })
    expect((await app.request('/public/careers')).status).toBe(404)
    expect((await app.request('/public/careers/reviews/inbound', { method: 'POST' })).status).toBe(404)
  })
})
