import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AuthEnv } from '../auth/middleware.js'
import { FlowError } from '../flows/engine.js'
import { currentTheme } from '../theme/index.js'
import { MAX_FILE_BYTES } from './documents.js'
import { JourneyError, type JourneyService } from './journey.js'
import { cpfScriptHash, renderClosedPage, renderLinkPage } from './page.js'
import { AdmissionError, type AdmissionService, CPF_NUMBER } from './service.js'

const statusOf: Record<AdmissionError['code'], ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 422,
  closed: 410,
}

const flowStatus = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 422,
} as const satisfies Record<string, ContentfulStatusCode>

export function createAdmissionApi(service: AdmissionService, journey?: JourneyService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    if (error instanceof AdmissionError)
      return c.json({ error: error.code, message: error.message }, statusOf[error.code])
    if (error instanceof JourneyError)
      return c.json({ error: error.code, message: error.message }, statusOf[error.code])
    if (error instanceof FlowError && error.code in flowStatus) {
      return c.json(
        { error: error.code, message: error.message },
        flowStatus[error.code as keyof typeof flowStatus],
      )
    }
    throw error
  })
  if (journey) {
    api.get('/me/journey', async (c) => c.json(await journey.mine(c.get('viewer'))))
    api.post('/me/checkins/:requestId/:key', async (c) => {
      const body = await c.req.json().catch(() => null)
      await journey.answer(c.get('viewer'), c.req.param('requestId'), c.req.param('key'), body, new Date())
      return c.json({ ok: true })
    })
    api.post('/:requestId/journey/:key/approve', async (c) => {
      const body = await c.req.json().catch(() => null)
      await journey.approve(c.get('viewer'), c.req.param('requestId'), c.req.param('key'), body)
      return c.json({ ok: true })
    })
  }
  api.post('/direct', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.startDirect(c.get('viewer'), body), 201)
  })
  api.get('/:requestId/record', async (c) =>
    c.json(await service.record(c.get('viewer'), c.req.param('requestId'))),
  )
  api.put('/:requestId/record', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.editRecord(c.get('viewer'), c.req.param('requestId'), body))
  })
  api.put('/:requestId/gap', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.fillGap(c.get('viewer'), c.req.param('requestId'), body))
  })
  api.get('/:requestId/documents', async (c) =>
    c.json({ documents: await service.documents(c.get('viewer'), c.req.param('requestId')) }),
  )
  api.get('/:requestId/documents/:key', async (c) => {
    const file = await service.readDocument(c.get('viewer'), c.req.param('requestId'), c.req.param('key'))
    return new Response(new Uint8Array(file.data), {
      headers: {
        'content-type': file.mediaType,
        'content-disposition': 'inline',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; img-src 'self'; object-src 'self'; sandbox",
      },
    })
  })
  api.post('/:requestId/link', async (c) =>
    c.json(await service.newLink(c.get('viewer'), c.req.param('requestId'))),
  )
  return api
}

const pageHeaders = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex',
  'content-security-policy': `default-src 'none'; script-src '${cpfScriptHash}'; style-src 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'`,
}

const FORM_ROOM = 64 * 1024

export function createPublicAdmissionApi(service: AdmissionService): Hono {
  const api = new Hono()
  const fail = async (error: unknown) => {
    if (error instanceof AdmissionError && (error.code === 'not_found' || error.code === 'closed')) {
      const message =
        error.code === 'closed'
          ? 'Esta admissão já terminou. Se precisar mandar algo, fale com o time de Gente.'
          : 'Este link não vale mais. Peça um novo ao time de Gente.'
      return new Response(renderClosedPage(message, await currentTheme()), {
        status: error.code === 'closed' ? 410 : 404,
        headers: pageHeaders,
      })
    }
    throw error
  }
  const limitTo = (maxSize: number, error: string) =>
    bodyLimit({
      maxSize,
      onError: (c) => c.redirect(`/public/admission/${c.req.param('link')}?error=${error}`, 303),
    })
  api.on('POST', '/:link/*', async (c, next) => {
    try {
      await service.checkLink(c.req.param('link'))
    } catch (error) {
      return fail(error)
    }
    await next()
  })
  api.get('/:link', async (c) => {
    try {
      const [page, theme] = await Promise.all([service.linkPage(c.req.param('link')), currentTheme()])
      return new Response(
        renderLinkPage(page, {
          link: c.req.param('link'),
          sent: c.req.query('sent') ?? null,
          error: c.req.query('error') ?? null,
          timeZone: service.timeZone,
          theme,
        }),
        { headers: pageHeaders },
      )
    } catch (error) {
      return fail(error)
    }
  })
  api.post('/:link/cpf', limitTo(FORM_ROOM, 'cpf'), async (c) => {
    const link = c.req.param('link')
    const back = (query: string) => c.redirect(`/public/admission/${link}?${query}`, 303)
    const form = await c.req.parseBody().catch(() => null)
    const value = typeof form?.cpf === 'string' ? form.cpf.slice(0, 40) : ''
    if (!value.trim()) return back('error=cpf')
    try {
      await service.receiveCpf(link, value)
      return back(`sent=${CPF_NUMBER}`)
    } catch (error) {
      if (error instanceof AdmissionError && error.code === 'invalid_input') return back('error=cpf')
      if (error instanceof AdmissionError && error.code === 'invalid_state') return back('error=locked')
      return fail(error)
    }
  })
  api.post('/:link/documents/:key', limitTo(MAX_FILE_BYTES + FORM_ROOM, 'too_large'), async (c) => {
    const link = c.req.param('link')
    const back = (query: string) => c.redirect(`/public/admission/${link}?${query}`, 303)
    const form = await c.req.parseBody().catch(() => null)
    const file = form?.file
    if (!(file instanceof File)) return back('error=missing')
    try {
      const state = await service.receiveDocument(
        link,
        c.req.param('key'),
        Buffer.from(await file.arrayBuffer()),
      )
      return back(
        `sent=${encodeURIComponent(c.req.param('key'))}${state.status === 'refused' ? '&refused=1' : ''}`,
      )
    } catch (error) {
      if (error instanceof AdmissionError && error.code === 'invalid_input') return back('error=file')
      if (error instanceof AdmissionError && error.code === 'invalid_state') return back('error=locked')
      return fail(error)
    }
  })
  return api
}
