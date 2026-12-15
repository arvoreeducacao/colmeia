import { Hono } from 'hono'
import type { CareersContentSource } from './content.js'
import { jobPostingJsonLd, type PublishedOpeningsSource, sortForPage, toCard } from './openings.js'
import type { CareersPage } from './types.js'

export type CareersApiDeps = {
  openings: PublishedOpeningsSource
  content: CareersContentSource
  publicPagePath?: string
}

const publicCache = 'public, max-age=60'

export function createCareersApi(deps: CareersApiDeps): Hono {
  const pagePath = deps.publicPagePath ?? '/careers'
  const app = new Hono()

  app.get('/', async (c) => {
    const [content, openings] = await Promise.all([deps.content.get(), deps.openings.listPublished()])
    const page: CareersPage = { content, openings: sortForPage(openings).map(toCard) }
    c.header('Cache-Control', publicCache)
    return c.json(page)
  })

  app.get('/openings/:slug', async (c) => {
    const slug = c.req.param('slug')
    const opening = await deps.openings.getPublished(slug)
    if (!opening) return c.json({ error: 'not_found' }, 404)
    const content = await deps.content.get()
    const pageUrl = new URL(`${pagePath}/${opening.slug}`, c.req.url).toString()
    c.header('Cache-Control', publicCache)
    return c.json({
      opening,
      companyName: content.companyName,
      structuredData: jobPostingJsonLd(opening, content.companyName, pageUrl),
    })
  })

  return app
}
