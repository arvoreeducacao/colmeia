import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createPublicThemeRoutes, createThemeApi } from './api.js'
import { currentTheme, setThemeStore } from './index.js'
import { ThemeStore } from './store.js'

const gente: Viewer = { personId: people.peopleTeam, roles: ['employee', 'people_team'] }
const employee: Viewer = { personId: people.manager, roles: ['employee'] }
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])
const brand = {
  name: 'Empresa Exemplo',
  primary: '45d0c1',
  accent: '#FFD23F',
  neutral: 'warm',
  font: 'figtree',
  displayFont: 'fraunces',
  radius: 'soft',
}

describe.skipIf(!testDatabaseUrl)('the organisation theme', () => {
  let pool: Pool
  let close: () => Promise<void>
  let store: ThemeStore

  const as = (viewer: Viewer) => {
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', viewer)
      await next()
    })
    app.route('/theme', createThemeApi(store))
    app.route('/public/theme', createPublicThemeRoutes(store))
    return app
  }
  const json = (viewer: Viewer, method: string, path: string, body: unknown) =>
    as(viewer).request(path, {
      method,
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    })

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const core = new CoreStore(pool, await createTestVault(pool))
    await core.upsertPerson({
      id: people.peopleTeam,
      name: 'Lia',
      preferredName: null,
      workEmail: 'lia@example.com',
      positionId: null,
      teamId: null,
      leaderId: null,
      status: 'active',
      startDate: '2026-01-05',
      endDate: null,
    })
    store = new ThemeStore(pool)
    setThemeStore(store)
  })

  afterAll(async () => {
    setThemeStore(null)
    await close()
  })

  it('serves the open-source theme before People saves a brand', async () => {
    const view = await (await as(employee).request('/theme')).json()
    expect(view.stored).toBe(false)
    expect(view.theme.name).toBe('Colmeia')
  })

  it('takes the first logo before People saves a brand, keeping the open-source colours', async () => {
    const first = await as(gente).request('/theme/images/mark', {
      method: 'PUT',
      body: new Uint8Array(png),
      headers: { 'content-type': 'image/png' },
    })
    expect(first.status).toBe(200)
    const view = await first.json()
    expect(view.stored).toBe(true)
    expect(view.theme).toMatchObject({ name: 'Colmeia', primary: '#26326B' })
    expect(view.theme.mark).toMatch(/^\/public\/theme\/images\/mark\?v=/)
    expect((await as(gente).request('/theme/images/mark', { method: 'DELETE' })).status).toBe(200)
  })

  it('lets only People save the brand and derives a readable action colour', async () => {
    expect((await json(employee, 'PUT', '/theme', brand)).status).toBe(403)
    expect((await json(gente, 'PUT', '/theme', { ...brand, neutral: 'neon' })).status).toBe(400)
    const saved = await json(gente, 'PUT', '/theme', brand)
    expect(saved.status).toBe(200)
    const view = await saved.json()
    expect(view.theme).toMatchObject({ name: 'Empresa Exemplo', primary: '#45D0C1', neutral: 'warm' })
    expect(view.contrast.adjusted).toBe(true)
    expect(view.theme.onPrimary).toBeNull()
    expect((await currentTheme()).name).toBe('Empresa Exemplo')
  })

  it('keeps the text colour People sets on the primary', async () => {
    const view = await (await json(gente, 'PUT', '/theme', { ...brand, onPrimary: '053b4b' })).json()
    expect(view.theme.onPrimary).toBe('#053B4B')
    expect(view.contrast).toMatchObject({ onAction: '#053B4B', onPrimaryUsed: true })
    expect((await json(gente, 'PUT', '/theme', { ...brand, onPrimary: 'blue' })).status).toBe(400)
  })

  it('reads a brand saved with only a colour pair as the open-source colours', async () => {
    const other = new ThemeStore(pool, 'pair-only')
    await pool.query(
      `INSERT INTO org_themes (key, name, pair, font, display_font, radius) VALUES ('pair-only', 'Empresa Par', 'petrol', 'figtree', 'figtree', 'soft')`,
    )
    expect(await other.get()).toMatchObject({
      name: 'Empresa Par',
      primary: '#26326B',
      accent: null,
      neutral: 'cool',
    })
  })

  it('takes a logo only as a real image and serves it locked down', async () => {
    const upload = (viewer: Viewer, type: string, body: Buffer) =>
      as(viewer).request('/theme/images/logo_light', {
        method: 'PUT',
        body: new Uint8Array(body),
        headers: { 'content-type': type },
      })
    expect((await upload(employee, 'image/png', png)).status).toBe(403)
    expect((await upload(gente, 'image/gif', png)).status).toBe(415)
    expect((await upload(gente, 'image/svg+xml', Buffer.from('not an image'))).status).toBe(400)
    expect((await upload(gente, 'image/png', Buffer.alloc(300_000))).status).toBe(413)
    expect((await upload(gente, 'image/png', png)).status).toBe(200)
    const pub = await (await as(employee).request('/public/theme')).json()
    expect(pub.name).toBe('Empresa Exemplo')
    expect(pub.logo.light).toMatch(/^\/public\/theme\/images\/logo_light\?v=/)
    const image = await as(employee).request('/public/theme/images/logo_light')
    expect(image.headers.get('content-type')).toBe('image/png')
    expect(image.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(Buffer.from(await image.arrayBuffer()).equals(png)).toBe(true)
    expect((await as(gente).request('/theme/images/logo_light', { method: 'DELETE' })).status).toBe(200)
    expect((await as(employee).request('/public/theme/images/logo_light')).status).toBe(404)
  })
})
