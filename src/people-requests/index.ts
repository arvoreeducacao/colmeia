import { Hono } from 'hono'
import type { InternalUsersConfig } from '../accounts/internal-users.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { PeopleRequests } from './model.js'
import { createPeopleRequestsReader, type PeopleRequestsReader } from './reader.js'

const off: PeopleRequests = { board: null, requests: [] }

export function peopleRequestsReaderOf(
  connection: InternalUsersConfig | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): PeopleRequestsReader | null {
  const boardId = env.PROPOLIS_PEOPLE_BOARD?.trim()
  if (!boardId || !connection) return null
  return createPeopleRequestsReader({ connection, boardId })
}

export function createPeopleRequestsApi(deps: {
  people: Pick<CoreStore, 'getPerson'>
  reader: PeopleRequestsReader | null
  log?: (message: string) => void
}): Hono<AuthEnv> {
  const log = deps.log ?? ((message) => console.warn(message))
  const api = new Hono<AuthEnv>()
  api.get('/', async (c) => {
    if (!deps.reader) return c.json(off)
    const person = await deps.people.getPerson(c.get('viewer').personId)
    if (!person) return c.json(off)
    try {
      return c.json(await deps.reader.requestsOf(person.workEmail))
    } catch (error) {
      log(`own requests did not load: ${error instanceof Error ? error.message : 'unknown error'}`)
      return c.json({ error: 'requests_unavailable' }, 502)
    }
  })
  return api
}
