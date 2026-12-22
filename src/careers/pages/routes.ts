import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { FileReaderBusy } from '../../files/isolated.js'
import { BundleError, bundleLimits } from './bundle.js'
import { TemplateSyntaxError } from './cleanup.js'
import { PagesError, type PagesService } from './service.js'
import { type PageKey, pageKeySchema, pageSourceSchema } from './types.js'

const publishSchema = z.object({ version: z.number().int().positive() })
const maxBody = 400_000
const zipTypes = ['application/zip', 'application/x-zip-compressed']

function sendsZip(c: Context): boolean {
  const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  return zipTypes.includes(type)
}

function pageOf(c: Context): PageKey | null {
  const parsed = pageKeySchema.safeParse(c.req.param('page'))
  return parsed.success ? parsed.data : null
}

async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))
  return parsed.success ? parsed.data : null
}

function failure(c: Context, error: unknown) {
  if (error instanceof PagesError)
    return c.json({ error: error.code }, error.code === 'forbidden' ? 403 : 404)
  if (error instanceof TemplateSyntaxError)
    return c.json({ error: 'template_syntax', detail: error.detail }, 422)
  if (error instanceof BundleError)
    return c.json({ error: 'invalid_bundle', reason: error.code, files: error.files }, 422)
  if (error instanceof FileReaderBusy) return c.json({ error: 'busy' }, 503)
  throw error
}

export function createPagesRoutes(service: PagesService): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  const tooLarge = (c: Context) => c.json({ error: 'too_large' }, 413)
  const jsonLimit = bodyLimit({ maxSize: maxBody, onError: tooLarge })
  const zipLimit = bodyLimit({ maxSize: bundleLimits.zipBytes, onError: tooLarge })
  app.use('*', (c, next) => (sendsZip(c) ? zipLimit(c, next) : jsonLimit(c, next)))
  app.onError((error, c) => failure(c, error))

  app.get('/', async (c) => c.json(await service.list(c.get('viewer'))))

  app.post('/clean', async (c) => {
    const source = await readBody(c, pageSourceSchema)
    if (!source) return c.json({ error: 'invalid_input' }, 400)
    return c.json(await service.clean(c.get('viewer'), source))
  })

  app.get('/:page', async (c) => {
    const page = pageOf(c)
    if (!page) return c.json({ error: 'not_found' }, 404)
    return c.json(await service.detail(c.get('viewer'), page))
  })

  app.get('/:page/versions/:number', async (c) => {
    const page = pageOf(c)
    const number = Number(c.req.param('number'))
    if (!page || !Number.isInteger(number) || number < 1) return c.json({ error: 'not_found' }, 404)
    return c.json(await service.version(c.get('viewer'), page, number))
  })

  app.post('/:page/versions', async (c) => {
    const page = pageOf(c)
    if (!page) return c.json({ error: 'not_found' }, 404)
    if (sendsZip(c)) {
      const bytes = new Uint8Array(await c.req.arrayBuffer())
      return c.json(await service.saveBundle(c.get('viewer'), page, bytes), 201)
    }
    const source = await readBody(c, pageSourceSchema)
    if (!source) return c.json({ error: 'invalid_input' }, 400)
    return c.json(await service.save(c.get('viewer'), page, source), 201)
  })

  app.post('/:page/publish', async (c) => {
    const page = pageOf(c)
    if (!page) return c.json({ error: 'not_found' }, 404)
    const input = await readBody(c, publishSchema)
    if (!input) return c.json({ error: 'invalid_input' }, 400)
    return c.json(await service.publish(c.get('viewer'), page, input.version))
  })

  return app
}

export function createPublicPagesRoutes(service: PagesService): Hono {
  const app = new Hono()
  app.get('/:page', async (c) => {
    const page = pageOf(c)
    if (!page) return c.json({ error: 'not_found' }, 404)
    try {
      const published = await service.publicPage(page)
      c.header('Cache-Control', 'public, max-age=60')
      return c.json(published)
    } catch (error) {
      return failure(c, error)
    }
  })
  return app
}
