import { z } from 'zod'
import { getJson } from '../accounts/http.js'
import type { InternalUsersConfig } from '../accounts/internal-users.js'
import { ownRequestSchema, type PeopleRequests, peopleBoardSchema } from './model.js'

export const PEOPLE_REQUESTS_TIMEOUT_MS = 6000

const answerSchema = z.object({ board: peopleBoardSchema, requests: z.array(ownRequestSchema) })

export type PeopleRequestsReader = { requestsOf(email: string): Promise<PeopleRequests> }

export function createPeopleRequestsReader(
  deps: { connection: InternalUsersConfig; boardId: string },
  fetcher: typeof fetch = fetch,
): PeopleRequestsReader {
  const { connection, boardId } = deps
  return {
    async requestsOf(email) {
      const query = new URLSearchParams({ email, board: boardId })
      const { data } = await getJson({
        system: 'propolis',
        step: 'own requests',
        url: `${connection.baseUrl}/internal/colmeia/requests?${query}`,
        headers: { ...connection.accessHeaders, 'x-api-key': connection.apiKey },
        schema: answerSchema,
        fetcher,
        timeoutMs: PEOPLE_REQUESTS_TIMEOUT_MS,
      })
      return data
    },
  }
}
