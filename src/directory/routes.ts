import { createHash, timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { type DirectorySource, lookupEntry } from './entries.js'

const digest = (value: string) => createHash('sha256').update(value).digest()

export function keyMatches(expected: string, given: string | undefined): boolean {
  return Boolean(given) && timingSafeEqual(digest(expected), digest(given ?? ''))
}

export function createDirectoryLookupRoutes(deps: {
  source: DirectorySource
  apiKey: string | null
  log?: Pick<Console, 'log'>
}): Hono {
  const app = new Hono()
  const log = deps.log ?? console
  app.get('/people', async (c) => {
    if (!deps.apiKey) return c.json({ error: 'not_found' }, 404)
    if (!keyMatches(deps.apiKey, c.req.header('x-api-key'))) {
      log.log('directory lookup: unauthorized')
      return c.json({ error: 'unauthorized' }, 401)
    }
    const email = c.req.query('email')?.trim()
    if (!email) {
      log.log('directory lookup: missing email')
      return c.json({ error: 'invalid' }, 400)
    }
    const [people, teams] = await Promise.all([deps.source.listPeople(), deps.source.listTeams()])
    const answer = lookupEntry(email, people, teams)
    log.log(`directory lookup: ${answer.person ? 'found' : 'unknown'}`)
    return c.json(answer)
  })
  return app
}
