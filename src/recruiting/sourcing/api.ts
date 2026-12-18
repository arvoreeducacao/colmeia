import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import type { Viewer } from '../../core/types.js'
import { isPeopleTeam } from '../../flows/policy.js'
import { handleError } from '../api.js'
import { firstName, type RecruitingContext, RecruitingError, viewerReader } from '../context.js'
import { type LinkedInClient, linkedInEventSchema } from './linkedin.js'
import type { SourcingService } from './service.js'
import type { ProspectStore } from './store.js'
import { manualProspectSchema, type Prospect } from './types.js'

const approveSchema = z.object({ prospectIds: z.array(z.uuid()).min(1).max(100).optional() })
const outreachSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  opening: z.string().trim().min(1).max(2000),
})

export function prospectCard(
  prospect: Prospect,
  email?: { subject: string; opening: string; body: string; manual: string; note: string },
  linkedIn: { by: string } | null = null,
) {
  return {
    id: prospect.id,
    name: prospect.name,
    city: prospect.city,
    headline: prospect.headline,
    profileUrl: prospect.profileUrl,
    foundVia: prospect.foundVia,
    foundWhere: prospect.foundWhere,
    why: prospect.why,
    hasEmail: prospect.hasEmail,
    status: prospect.status,
    applicationId: prospect.applicationId,
    contactedAt: prospect.contactedAt,
    repliedAt: prospect.repliedAt,
    channel: prospect.channel,
    linkedIn,
    email: email ?? null,
  }
}

export function createSourcingRoutes(deps: {
  ctx: RecruitingContext
  sourcing: SourcingService
  prospects: ProspectStore
}): Hono<AuthEnv> {
  const { ctx, sourcing, prospects } = deps
  const api = new Hono<AuthEnv>()
  const viewerOf = (c: { get(key: 'viewer'): Viewer }) => c.get('viewer')
  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })

  api.get('/openings/:id/prospects', async (c) => {
    const viewer = viewerOf(c)
    const opening = await ctx.requireOpening(viewer, c.req.param('id'))
    const list = (await prospects.list({ openingId: opening.id })).filter(
      (prospect) => prospect.status !== 'discarded',
    )
    const waiting = list.filter((prospect) => prospect.status === 'found')
    const outreach = isPeopleTeam(viewer)
      ? await sourcing.previews(waiting, viewerReader(viewer, 'outreach_review'))
      : new Map()
    const sender = await sourcing.linkedInSender(opening)
    const by = sender ? firstName(await ctx.nameOf(sender.personId)) : null
    return c.json({
      prospects: await Promise.all(
        list.map(async (prospect) => {
          const linkedIn = by && sourcing.canReachByLinkedIn(prospect, sender) ? { by } : null
          const text = outreach.get(prospect.id)
          if (!text) return prospectCard(prospect, undefined, linkedIn)
          const message = await sourcing.compose(opening, prospect, text)
          return prospectCard(
            prospect,
            {
              subject: message.subject,
              opening: text.opening,
              body: message.body,
              manual: message.manual,
              note: sourcing.inviteNote(text),
            },
            linkedIn,
          )
        }),
      ),
    })
  })

  api.get('/openings/:id/prospects/room', async (c) => {
    const viewer = viewerOf(c)
    const opening = await ctx.requireOpening(viewer, c.req.param('id'))
    return c.json(await sourcing.room(opening))
  })

  api.get('/linkedin', async (c) => c.json(await sourcing.linkedInStatus(viewerOf(c))))

  api.post('/linkedin/connect', async (c) => {
    const link = await sourcing.connectLinkedIn(viewerOf(c))
    return c.json(link, 201)
  })

  api.post('/linkedin/disconnect', async (c) => {
    await sourcing.disconnectLinkedIn(viewerOf(c))
    return c.json({ disconnected: true })
  })

  api.post('/openings/:id/prospects/search', async (c) => {
    const found = await sourcing.search(viewerOf(c), c.req.param('id'))
    return c.json({ found: found.length, prospects: found.map((prospect) => prospectCard(prospect)) }, 201)
  })

  api.post('/openings/:id/prospects', async (c) => {
    const input = manualProspectSchema.parse(await c.req.json())
    const prospect = await sourcing.addManual(viewerOf(c), c.req.param('id'), input)
    return c.json({ prospect: prospectCard(prospect) }, 201)
  })

  api.post('/openings/:id/prospects/approve', async (c) => {
    const { prospectIds } = approveSchema.parse(await c.req.json().catch(() => ({})))
    const approved = await sourcing.approve(viewerOf(c), c.req.param('id'), prospectIds)
    return c.json({ approved })
  })

  api.post('/prospects/:id/discard', async (c) => {
    await sourcing.discard(viewerOf(c), c.req.param('id'))
    return c.json({ ok: true })
  })

  api.put('/prospects/:id/outreach', async (c) => {
    const input = outreachSchema.parse(await c.req.json())
    const prospect = await sourcing.editOutreach(viewerOf(c), c.req.param('id'), input)
    return c.json({ prospect: prospectCard(prospect) })
  })

  api.post('/prospects/:id/contacted', async (c) => {
    const prospect = await sourcing.markContacted(viewerOf(c), c.req.param('id'))
    return c.json({ prospect: prospectCard(prospect) })
  })

  return api
}

const page = (title: string, body: string) => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:var(--brand-font,system-ui,sans-serif);max-width:32rem;margin:4rem auto;padding:0 1.25rem;line-height:1.5;color:var(--brand-ink,#1d1d1f);background:var(--brand-bg,#fff)}
button{font:inherit;padding:.6rem 1.1rem;border-radius:var(--brand-radius-control,8px);border:0;background:var(--brand-action,#1d1d1f);color:var(--brand-on-action,#fff);cursor:pointer}
button:focus-visible{outline:2px solid var(--brand-action-text,#26326b);outline-offset:2px}</style></head>
<body>${body}</body></html>`

export function createOptOutRoutes(sourcing: SourcingService): Hono {
  const api = new Hono()
  api.use('*', bodyLimit({ maxSize: 4 * 1024 }))
  api.get('/:token', (c) =>
    c.html(
      page(
        'Não receber mais mensagens',
        `<h1>Não receber mais mensagens sobre vagas</h1>
<p>Se confirmar, apagamos seus dados desta busca e nenhuma vaga nossa volta a procurar você.</p>
<form method="post"><button type="submit">Confirmar</button></form>`,
      ),
    ),
  )
  api.post('/:token', async (c) => {
    const done = await sourcing.optOut(c.req.param('token'))
    if (!done) throw new RecruitingError('not_found', 'link not found')
    return c.html(
      page('Pronto', '<h1>Pronto</h1><p>Você não vai receber mais mensagens nossas sobre vagas.</p>'),
    )
  })
  api.onError((error, c) => {
    if (error instanceof RecruitingError) {
      return c.html(page('Link inválido', '<h1>Link inválido</h1><p>Este link não vale mais.</p>'), 404)
    }
    throw error
  })
  return api
}

export function createLinkedInHookRoutes(sourcing: SourcingService, client: LinkedInClient): Hono {
  const api = new Hono()
  api.use('*', bodyLimit({ maxSize: 32 * 1024 }))
  api.post('/webhook', async (c) => {
    const body = await c.req.text()
    if (!client.verify(body, c.req.header('x-arvore-signature')))
      return c.json({ error: 'bad signature' }, 401)
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    } catch {
      return c.json({ error: 'invalid body' }, 400)
    }
    const event = linkedInEventSchema.safeParse(parsed)
    if (!event.success) return c.json({ ok: true, ignored: true })
    await sourcing.onLinkedInEvent(event.data)
    return c.json({ ok: true })
  })
  return api
}
