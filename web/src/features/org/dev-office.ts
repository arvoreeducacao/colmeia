import type { Hono } from 'hono'
import type { AuthEnv } from '../../../../src/auth/middleware.js'

let devApi: Promise<Hono<AuthEnv>> | undefined

async function createDevApi(): Promise<Hono<AuthEnv>> {
  const [{ Hono }, { createOrgApi }, { exampleOrg }, { exampleOfficePlan }, store, source, session] =
    await Promise.all([
      import('hono'),
      import('../../../../src/org/api.js'),
      import('../../../../src/org/fixtures.js'),
      import('../../../../src/org/office-fixtures.js'),
      import('../../../../src/org/plan-store.js'),
      import('../../../../src/org/source.js'),
      import('../../session/fixture-session.js'),
    ])
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', {
      personId: session.fixtureSession.person.id,
      roles: session.fixtureSession.roles,
    })
    await next()
  })
  app.route(
    '/',
    createOrgApi({
      source: source.inMemoryOrgSource(exampleOrg),
      plans: store.inMemoryOfficePlans(exampleOfficePlan),
    }),
  )
  return app
}

export function devOfficeRequest(path: string, init?: RequestInit): Promise<Response> {
  devApi ??= createDevApi()
  return devApi.then((app) => app.request(path, init))
}

export async function devAwareFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    const response = await fetch(input, init)
    if (response.status < 500) return response
  } catch {}
  return devOfficeRequest(input.replace(/^\/api\/org/, ''), init)
}
