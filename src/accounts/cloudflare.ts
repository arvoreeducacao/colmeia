import { z } from 'zod'
import { fullName, getJson, MAX_PAGES, tooManyPages } from './http.js'
import type { AccountReader, ExternalAccount } from './types.js'

export type CloudflareReaderConfig = { accountId: string; token: string }

const API = 'https://api.cloudflare.com/client/v4'

const pageSchema = z.object({
  result: z.array(
    z.object({
      id: z.string(),
      status: z.string().optional(),
      user: z.object({
        email: z.string(),
        first_name: z.string().nullish(),
        last_name: z.string().nullish(),
      }),
    }),
  ),
  result_info: z.object({ total_pages: z.number().optional() }).optional(),
})

export function cloudflareConfigOf(env: NodeJS.ProcessEnv): CloudflareReaderConfig | null {
  const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN } = env
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_API_TOKEN) return null
  return { accountId: CLOUDFLARE_ACCOUNT_ID, token: CLOUDFLARE_API_TOKEN }
}

export function createCloudflareReader(
  config: CloudflareReaderConfig,
  fetcher: typeof fetch = fetch,
): AccountReader {
  return {
    systemId: 'cloudflare',
    async read() {
      const accounts: ExternalAccount[] = []
      for (let number = 1; number <= MAX_PAGES; number++) {
        const { data } = await getJson({
          system: 'cloudflare',
          step: 'members',
          url: `${API}/accounts/${encodeURIComponent(config.accountId)}/members?per_page=50&page=${number}`,
          headers: { authorization: `Bearer ${config.token}` },
          schema: pageSchema,
          fetcher,
        })
        for (const member of data.result) {
          accounts.push({
            id: member.id,
            emails: member.user.email ? [member.user.email] : [],
            name: fullName(member.user.first_name, member.user.last_name),
            login: null,
            active: member.status === 'accepted',
          })
        }
        if (number >= (data.result_info?.total_pages ?? 1) || data.result.length === 0) return accounts
      }
      throw tooManyPages('cloudflare', 'members')
    },
  }
}
