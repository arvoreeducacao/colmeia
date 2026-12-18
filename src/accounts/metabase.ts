import { z } from 'zod'
import { fullName, getJson, httpsBase, MAX_PAGES, tooManyPages } from './http.js'
import type { AccountReader, ExternalAccount } from './types.js'

export type MetabaseReaderConfig = { baseUrl: string; apiKey: string }

const PAGE_SIZE = 200

const userSchema = z.object({
  id: z.union([z.number(), z.string()]),
  email: z.string().nullish(),
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  is_active: z.boolean().optional(),
})

const answerSchema = z.union([
  z.array(userSchema),
  z.object({ data: z.array(userSchema), total: z.number().optional() }),
])

export function metabaseConfigOf(env: NodeJS.ProcessEnv): MetabaseReaderConfig | null {
  const { METABASE_URL, METABASE_API_KEY } = env
  if (!METABASE_URL || !METABASE_API_KEY) return null
  return { baseUrl: httpsBase(METABASE_URL, 'METABASE_URL'), apiKey: METABASE_API_KEY }
}

export function createMetabaseReader(
  config: MetabaseReaderConfig,
  fetcher: typeof fetch = fetch,
): AccountReader {
  return {
    systemId: 'metabase',
    async read() {
      const accounts: ExternalAccount[] = []
      let offset = 0
      for (let page = 0; page < MAX_PAGES; page++) {
        const query = new URLSearchParams({
          status: 'active',
          limit: String(PAGE_SIZE),
          offset: String(offset),
        })
        const { data } = await getJson({
          system: 'metabase',
          step: 'users',
          url: `${config.baseUrl}/api/user?${query}`,
          headers: { 'x-api-key': config.apiKey },
          schema: answerSchema,
          fetcher,
        })
        const users = Array.isArray(data) ? data : data.data
        const total = Array.isArray(data) ? undefined : data.total
        for (const user of users) {
          accounts.push({
            id: String(user.id),
            emails: user.email ? [user.email] : [],
            name: fullName(user.first_name, user.last_name),
            login: null,
            active: user.is_active !== false,
          })
        }
        offset += users.length
        if (total === undefined || users.length === 0 || offset >= total) return accounts
      }
      throw tooManyPages('metabase', 'users')
    },
  }
}
