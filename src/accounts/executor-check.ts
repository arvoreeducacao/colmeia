import { Hono } from 'hono'
import { z } from 'zod'
import { ExecutorFailure } from '../access/ports.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import type { ExecutorMode, ExecutorServiceClient, ServiceSystem } from './executor-service.js'
import type { RevokerPeople } from './revoker.js'

export type ExecutorStatus = {
  mode: ExecutorMode
  readAt: string | null
  error: string | null
  systems: ServiceSystem[]
}

export type ExecutorCheckEntry = {
  by: string
  action: 'grant' | 'revoke'
  system: string
  email: string
  outcome: string
  detail: string | null
}

export const CHECK_PREFIX = 'teste-colmeia'
export const CHECK_NAME = 'Colmeia check'

const checkBody = z.object({
  action: z.enum(['grant', 'revoke']),
  system: z.string().regex(/^[a-z0-9-]{1,80}$/),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email()),
})

const sees = (viewer: Viewer) => viewer.roles.some((role) => role === 'people_team' || role === 'admin')
const isAdmin = (viewer: Viewer) => viewer.roles.includes('admin')

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1)

export function createExecutorCheckRoutes(deps: {
  status: () => ExecutorStatus
  client: ExecutorServiceClient | undefined
  people: RevokerPeople
  domains: readonly string[]
  audit?: (entry: ExecutorCheckEntry) => void
}): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  const audit = deps.audit ?? ((entry) => console.info('access executor check', JSON.stringify(entry)))
  const domains = new Set(deps.domains.map((domain) => domain.toLowerCase()))
  const canCheck = (viewer: Viewer) =>
    isAdmin(viewer) && deps.client !== undefined && deps.status().mode !== 'off'

  app.get('/', (c) => {
    const viewer = c.get('viewer')
    if (!sees(viewer)) return c.json({ error: 'forbidden' }, 403)
    return c.json({ ...deps.status(), canCheck: canCheck(viewer) })
  })

  app.post('/check', async (c) => {
    const viewer = c.get('viewer')
    if (!canCheck(viewer) || !deps.client) return c.json({ error: 'forbidden' }, 403)
    const parsed = checkBody.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) return c.json({ error: 'invalid_body' }, 400)
    const { action, system, email } = parsed.data
    if (!email.startsWith(CHECK_PREFIX) || !domains.has(domainOf(email)))
      return c.json({ error: 'not_a_check_address' }, 422)
    const people = await deps.people.listPeople()
    if (people.some((person) => person.workEmail?.trim().toLowerCase() === email))
      return c.json({ error: 'belongs_to_a_person' }, 422)
    const listed = deps.status().systems.find((item) => item.id === system)
    if (!listed) return c.json({ error: 'unknown_system' }, 422)
    if (!listed[action]) return c.json({ error: 'not_enabled' }, 422)
    const entry = { by: viewer.personId, action, system, email }
    try {
      const result = await deps.client.order({
        action,
        system,
        email,
        name: CHECK_NAME,
        scope: null,
        githubLogin: null,
      })
      audit({ ...entry, outcome: result.outcome, detail: result.detail })
      return c.json(result)
    } catch (error) {
      const failure =
        error instanceof ExecutorFailure
          ? { outcome: error.code, detail: error.message }
          : { outcome: 'failed', detail: 'Não deu para falar com o serviço de acessos.' }
      audit({ ...entry, ...failure })
      return c.json({ error: failure.outcome, detail: failure.detail }, 502)
    }
  })

  return app
}
