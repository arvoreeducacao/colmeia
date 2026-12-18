import { z } from 'zod'
import { accessHeadersOf, fullName, getJson, httpsBase } from './http.js'
import type { AccountReader, ExternalAccount } from './types.js'

export type MetabaseReaderConfig = { baseUrl: string; apiKey: string; accessHeaders?: Record<string, string> }

const userSchema = z.object({
  id: z.union([z.number(), z.string()]),
  email: z.string().nullish(),
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  common_name: z.string().nullish(),
})

const answerSchema = z.union([z.array(userSchema), z.object({ data: z.array(userSchema) })])

export function metabaseConfigOf(env: NodeJS.ProcessEnv): MetabaseReaderConfig | null {
  const { METABASE_URL, METABASE_API_KEY } = env
  if (!METABASE_URL || !METABASE_API_KEY) return null
  return {
    baseUrl: httpsBase(METABASE_URL, 'METABASE_URL'),
    apiKey: METABASE_API_KEY,
    accessHeaders: accessHeadersOf(env),
  }
}

export function createMetabaseReader(
  config: MetabaseReaderConfig,
  fetcher: typeof fetch = fetch,
): AccountReader {
  return {
    systemId: 'metabase',
    async read() {
      const { data } = await getJson({
        system: 'metabase',
        step: 'users',
        url: `${config.baseUrl}/api/user/recipients`,
        headers: { ...config.accessHeaders, 'x-api-key': config.apiKey },
        schema: answerSchema,
        fetcher,
      })
      const users = Array.isArray(data) ? data : data.data
      return users.map(
        (user): ExternalAccount => ({
          id: String(user.id),
          emails: user.email ? [user.email] : [],
          name: fullName(user.first_name, user.last_name) ?? fullName(user.common_name),
          login: null,
          active: true,
        }),
      )
    },
  }
}
