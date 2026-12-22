import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { isPeopleTeam } from '../flows/policy.js'
import { contractOf, linksFor, needsContract } from './contract.js'
import { quickLinkInputSchema } from './model.js'
import type { QuickLinkStore } from './store.js'

export type QuickLinksDeps = {
  store: QuickLinkStore
  contracts: { listContractTypes(personIds: readonly string[]): Promise<Map<string, string | null>> }
}

const validId = (id: string) => z.uuid().safeParse(id).success

export function createQuickLinksApi({ store, contracts }: QuickLinksDeps): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()

  api.get('/mine', async (c) => {
    const { personId } = c.get('viewer')
    const [links, types] = await Promise.all([store.list(), contracts.listContractTypes([personId])])
    const contract = contractOf(types.get(personId))
    return c.json({
      contract,
      needsContract: needsContract(links, contract),
      links: linksFor(links, contract),
    })
  })

  api.use('*', async (c, next) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    return next()
  })

  api.get('/', async (c) => c.json({ links: await store.list() }))

  api.post('/', async (c) => {
    const input = quickLinkInputSchema.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: 'invalid_input' }, 400)
    return c.json(await store.create(input.data, c.get('viewer').personId), 201)
  })

  api.put('/:id', async (c) => {
    const id = c.req.param('id')
    const input = quickLinkInputSchema.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: 'invalid_input' }, 400)
    const link = validId(id) ? await store.update(id, input.data, c.get('viewer').personId) : undefined
    return link ? c.json(link) : c.json({ error: 'not_found' }, 404)
  })

  api.delete('/:id', async (c) => {
    const id = c.req.param('id')
    if (!validId(id) || !(await store.remove(id))) return c.json({ error: 'not_found' }, 404)
    return c.json({ ok: true })
  })

  return api
}
