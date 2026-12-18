import { z } from 'zod'
import { fullName, getJson, MAX_PAGES, tooManyPages } from './http.js'
import type { AccountReader, ExternalAccount } from './types.js'

export type HubSpotReaderConfig = { token: string }

const USERS_URL = 'https://api.hubapi.com/settings/v3/users/'

const pageSchema = z.object({
  results: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      email: z.string().nullish(),
      firstName: z.string().nullish(),
      lastName: z.string().nullish(),
      isDeactivated: z.boolean().optional(),
      archived: z.boolean().optional(),
    }),
  ),
  paging: z.object({ next: z.object({ after: z.string() }).optional() }).optional(),
})

export function hubspotConfigOf(env: NodeJS.ProcessEnv): HubSpotReaderConfig | null {
  return env.HUBSPOT_ACCESS_TOKEN ? { token: env.HUBSPOT_ACCESS_TOKEN } : null
}

export function createHubSpotReader(
  config: HubSpotReaderConfig,
  fetcher: typeof fetch = fetch,
): AccountReader {
  return {
    systemId: 'hubspot',
    async read() {
      const accounts: ExternalAccount[] = []
      let after: string | undefined
      for (let page = 0; page < MAX_PAGES; page++) {
        const query = new URLSearchParams({ limit: '100' })
        if (after) query.set('after', after)
        const { data } = await getJson({
          system: 'hubspot',
          step: 'users',
          url: `${USERS_URL}?${query}`,
          headers: { authorization: `Bearer ${config.token}` },
          schema: pageSchema,
          fetcher,
        })
        for (const user of data.results) {
          accounts.push({
            id: String(user.id),
            emails: user.email ? [user.email] : [],
            name: fullName(user.firstName, user.lastName),
            login: null,
            active: !user.isDeactivated && !user.archived,
          })
        }
        const next = data.paging?.next?.after
        if (!next || next === after) return accounts
        after = next
      }
      throw tooManyPages('hubspot', 'users')
    },
  }
}
