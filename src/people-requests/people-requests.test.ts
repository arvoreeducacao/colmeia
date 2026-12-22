import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import type { Person } from '../core/types.js'
import { createPeopleRequestsApi, peopleRequestsReaderOf } from './index.js'
import { createPeopleRequestsReader, type PeopleRequestsReader } from './reader.js'

const connection = {
  baseUrl: 'https://requests.example.com',
  apiKey: 'service-key',
  accessHeaders: { 'cf-access-client-id': 'client' },
}

const answer = {
  board: {
    name: 'People',
    description: 'Ask here for benefits.',
    newRequestUrl: 'https://requests.example.com/b/people/new',
  },
  requests: [
    {
      id: 'GEN-1',
      url: 'https://requests.example.com/r/GEN-1',
      title: 'Access for my parents',
      stage: 'waiting_requester',
      stageLabel: 'Waiting',
      waitingOnYou: true,
      createdAt: '2026-12-18T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
    },
  ],
}

const answering = (body: unknown, status = 200) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json(body, { status }))

const ana = { id: 'p-ana', workEmail: 'ana@example.com' } as Person

function app(reader: PeopleRequestsReader | null, log = vi.fn()) {
  const server = new Hono<AuthEnv>()
  server.use('*', async (c, next) => {
    c.set('viewer', { personId: 'p-ana', roles: ['employee'] })
    await next()
  })
  server.route(
    '/people-requests',
    createPeopleRequestsApi({
      people: { getPerson: async (id) => (id === ana.id ? ana : undefined) },
      reader,
      log,
    }),
  )
  return { server, log }
}

describe('own requests reader', () => {
  it('asks only for the requests of that e-mail on the configured board', async () => {
    const fetcher = answering(answer)
    const reader = createPeopleRequestsReader({ connection, boardId: 'people' }, fetcher as typeof fetch)
    const result = await reader.requestsOf('ana@example.com')
    const [url, init] = fetcher.mock.calls[0] ?? []
    expect(String(url)).toBe(
      'https://requests.example.com/internal/colmeia/requests?email=ana%40example.com&board=people',
    )
    expect(init?.headers).toMatchObject({ 'x-api-key': 'service-key', 'cf-access-client-id': 'client' })
    expect(result.board?.name).toBe('People')
    expect(result.requests).toEqual([
      {
        id: 'GEN-1',
        url: 'https://requests.example.com/r/GEN-1',
        title: 'Access for my parents',
        stageLabel: 'Waiting',
        waitingOnYou: true,
        createdAt: '2026-12-18T12:00:00.000Z',
      },
    ])
  })

  it('refuses an answer whose link is not https', async () => {
    const unsafe = { ...answer, requests: [{ ...answer.requests[0], url: 'javascript:alert(1)' }] }
    const reader = createPeopleRequestsReader(
      { connection, boardId: 'people' },
      answering(unsafe) as typeof fetch,
    )
    await expect(reader.requestsOf('ana@example.com')).rejects.toThrow('unexpected answer')
  })

  it('is off without the board or without the connection', () => {
    expect(peopleRequestsReaderOf(connection, {})).toBeNull()
    expect(peopleRequestsReaderOf(connection, { PROPOLIS_PEOPLE_BOARD: ' ' })).toBeNull()
    expect(peopleRequestsReaderOf(null, { PROPOLIS_PEOPLE_BOARD: 'people' })).toBeNull()
    expect(peopleRequestsReaderOf(connection, { PROPOLIS_PEOPLE_BOARD: 'people' })).not.toBeNull()
  })
})

describe('GET /people-requests', () => {
  it('reads with the work e-mail of the signed-in person, whatever the address says', async () => {
    const requestsOf = vi.fn(async () => ({ board: answer.board, requests: [] }))
    const response = await app({ requestsOf }).server.request('/people-requests?email=other@example.com')
    expect(response.status).toBe(200)
    expect(requestsOf).toHaveBeenCalledExactlyOnceWith('ana@example.com')
  })

  it('answers no board when it is off', async () => {
    const response = await app(null).server.request('/people-requests')
    expect(await response.json()).toEqual({ board: null, requests: [] })
  })

  it('answers 502 when the board does not answer, and logs no e-mail', async () => {
    const reader = createPeopleRequestsReader(
      { connection, boardId: 'people' },
      answering({ error: 'board_not_found' }, 404) as typeof fetch,
    )
    const { server, log } = app(reader)
    const response = await server.request('/people-requests')
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'requests_unavailable' })
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'own requests did not load: propolis own requests failed with status 404',
    )
  })
})
