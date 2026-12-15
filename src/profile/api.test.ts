import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import { examplePeopleIds } from '../org/fixtures.js'
import { createProfileApi } from './api.js'
import { exampleProfileData } from './fixtures.js'
import { peopleListSchema, profileSchema } from './profile.js'
import { inMemoryProfileSource } from './source.js'

const id = (key: string) => examplePeopleIds[key] as string

function apiAs(viewer: Viewer) {
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', viewer)
    await next()
  })
  app.route(
    '/',
    createProfileApi({ source: inMemoryProfileSource(exampleProfileData), today: () => '2026-12-15' }),
  )
  return app
}

const marta = apiAs({ personId: id('marta'), roles: ['employee', 'people_team'] })

describe('profile api', () => {
  it('lists people with the count of each group', async () => {
    const response = await marta.request('/people')
    expect(response.status).toBe(200)
    const list = peopleListSchema.parse(await response.json())
    expect(list.counts.active).toBe(27)
  })

  it('answers the profile of a person as the signed-in viewer sees it', async () => {
    const response = await marta.request(`/people/${id('lara')}`)
    expect(response.status).toBe(200)
    const profile = profileSchema.parse(await response.json())
    expect(profile.person.name).toBe('Lara Seixas')
    expect(profile.fields.map((entry) => entry.field)).not.toContain('salary')
  })

  it('answers 404 for an unknown person or an id that is not a uuid', async () => {
    expect((await marta.request('/people/00000000-0000-4000-8000-ffff00000001')).status).toBe(404)
    expect((await marta.request('/people/lara')).status).toBe(404)
  })
})
