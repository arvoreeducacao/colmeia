import { z } from 'zod'
import { fullName, getJson, httpsBase, MAX_PAGES, sameOrigin, tooManyPages } from './http.js'
import type { AccountReader, ExternalAccount } from './types.js'

export type PostHogReaderConfig = { host: string; apiKey: string }

const pageSchema = z.object({
  results: z.array(
    z.object({
      user: z.object({
        uuid: z.string(),
        email: z.string(),
        first_name: z.string().nullish(),
        last_name: z.string().nullish(),
        is_active: z.boolean().optional(),
      }),
    }),
  ),
  next: z.string().nullish(),
})

export function posthogConfigOf(env: NodeJS.ProcessEnv): PostHogReaderConfig | null {
  const { POSTHOG_HOST, POSTHOG_PERSONAL_API_KEY } = env
  if (!POSTHOG_HOST || !POSTHOG_PERSONAL_API_KEY) return null
  return { host: httpsBase(POSTHOG_HOST, 'POSTHOG_HOST'), apiKey: POSTHOG_PERSONAL_API_KEY }
}

export function createPostHogReader(
  config: PostHogReaderConfig,
  fetcher: typeof fetch = fetch,
): AccountReader {
  return {
    systemId: 'posthog',
    async read() {
      const accounts: ExternalAccount[] = []
      const seen = new Set<string>()
      let url: string | null = `${config.host}/api/organizations/@current/members/?limit=100`
      for (let page = 0; page < MAX_PAGES && url; page++) {
        if (!sameOrigin(url, config.host)) throw new Error('posthog members next page is on another host')
        if (seen.has(url)) throw new Error('posthog members next page repeats')
        seen.add(url)
        const { data } = await getJson({
          system: 'posthog',
          step: 'members',
          url,
          headers: { authorization: `Bearer ${config.apiKey}` },
          schema: pageSchema,
          fetcher,
        })
        for (const { user } of data.results) {
          accounts.push({
            id: user.uuid,
            emails: user.email ? [user.email] : [],
            name: fullName(user.first_name, user.last_name),
            login: null,
            active: user.is_active !== false,
          })
        }
        if (!data.next) return accounts
        url = data.next
      }
      throw tooManyPages('posthog', 'members')
    },
  }
}
