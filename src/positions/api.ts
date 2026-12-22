import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { CatalogError, type PositionCatalog } from '../core/catalog.js'
import { MergeError } from '../core/position-merges.js'
import { isPeopleTeam } from '../flows/policy.js'
import { MergeRefused, type MergeService } from './merge-service.js'
import { correctionInputSchema, mergeInputSchema, seniorityNameSchema, titleSchema } from './model.js'
import { NeedsReview, PositionsError, type PositionsService } from './service.js'

const titleBody = z.object({ title: titleSchema })
const nameBody = z.object({ name: seniorityNameSchema })
const archivedBody = z.object({ archived: z.boolean() })
const undoBody = z.object({ key: z.string().max(100) })
const idList = z.array(z.uuid()).min(1).max(50)
const orderBody = z.object({ ids: z.array(z.uuid()).min(1).max(100) })

const body = async <T extends z.ZodType>(c: Context<AuthEnv>, schema: T): Promise<z.infer<T> | undefined> =>
  schema.safeParse(await c.req.json().catch(() => null)).data

function idOf(c: Context): string {
  const id = z.uuid().safeParse(c.req.param('id'))
  if (!id.success) throw new CatalogError('not_found')
  return id.data
}

export function createPositionsApi({
  service,
  merges,
  catalog,
}: {
  service: PositionsService
  merges: MergeService
  catalog: PositionCatalog
}): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  const invalid = (c: Context<AuthEnv>) => c.json({ error: 'invalid_input' }, 400)

  api.onError((error, c) => {
    if (error instanceof NeedsReview)
      return c.json({ error: 'needs_review', key: error.key, effects: error.effects }, 409)
    if (error instanceof MergeRefused)
      return error.code === 'changed'
        ? c.json({ error: error.code }, 409)
        : c.json({ error: error.code, choice: error.choice }, 422)
    if (error instanceof MergeError)
      return c.json({ error: error.code }, error.code === 'not_found' ? 404 : 409)
    if (error instanceof PositionsError)
      return c.json({ error: error.code }, error.code === 'unknown_person' ? 404 : 422)
    if (error instanceof CatalogError) {
      if (error.code === 'not_found') return c.json({ error: error.code }, 404)
      if (error.code === 'invalid_order') return c.json({ error: error.code }, 409)
      return c.json({ error: error.code, existing: error.existing }, 409)
    }
    throw error
  })

  api.use('*', async (c, next) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    return next()
  })

  api.get('/', async (c) => c.json(await service.list()))
  api.get('/options', async (c) => c.json(await service.options()))

  api.post('/', async (c) => {
    const input = await body(c, titleBody)
    if (!input) return invalid(c)
    return c.json({ id: await catalog.createPosition(input.title, c.get('viewer').personId) }, 201)
  })

  api.post('/seniorities', async (c) => {
    const input = await body(c, nameBody)
    if (!input) return invalid(c)
    return c.json({ id: await catalog.createSeniority(input.name, c.get('viewer').personId) }, 201)
  })

  api.put('/seniorities/order', async (c) => {
    const input = await body(c, orderBody)
    if (!input) return invalid(c)
    await catalog.orderSeniorities(input.ids, c.get('viewer').personId)
    return c.json({ ok: true })
  })

  api.put('/seniorities/:id', async (c) => {
    const input = await body(c, nameBody)
    if (!input) return invalid(c)
    await catalog.renameSeniority(idOf(c), input.name, c.get('viewer').personId)
    return c.json({ ok: true })
  })

  api.put('/seniorities/:id/archived', async (c) => {
    const input = await body(c, archivedBody)
    if (!input) return invalid(c)
    await catalog.archiveSeniority(idOf(c), input.archived, c.get('viewer').personId)
    return c.json({ ok: true })
  })

  api.get('/cleanup', async (c) => c.json({ groups: await merges.cleanup() }))

  api.get('/merges', async (c) => c.json({ merges: await merges.records() }))

  api.get('/merges/preview', async (c) => {
    const ids = idList.safeParse(c.req.queries('id') ?? [])
    if (!ids.success) return invalid(c)
    return c.json(await merges.preview(ids.data))
  })

  api.post('/merges', async (c) => {
    const input = await body(c, mergeInputSchema)
    if (!input) return invalid(c)
    return c.json({ id: await merges.merge(input, c.get('viewer').personId) }, 201)
  })

  api.get('/merges/:id/undo', async (c) => c.json(await merges.undoPreview(idOf(c))))

  api.post('/merges/:id/undo', async (c) => {
    const input = await body(c, undoBody)
    if (!input) return invalid(c)
    await merges.undo(idOf(c), input.key, c.get('viewer').personId)
    return c.json({ ok: true })
  })

  api.get('/people/:id', async (c) => c.json(await service.placement(idOf(c))))

  api.put('/people/:id', async (c) => {
    const input = await body(c, correctionInputSchema)
    if (!input) return invalid(c)
    await service.correct(idOf(c), input, c.get('viewer').personId)
    return c.json({ ok: true })
  })

  api.put('/:id', async (c) => {
    const input = await body(c, titleBody)
    if (!input) return invalid(c)
    await catalog.renamePosition(idOf(c), input.title, c.get('viewer').personId)
    return c.json({ ok: true })
  })

  api.put('/:id/archived', async (c) => {
    const input = await body(c, archivedBody)
    if (!input) return invalid(c)
    await catalog.archivePosition(idOf(c), input.archived, c.get('viewer').personId)
    return c.json({ ok: true })
  })

  return api
}
