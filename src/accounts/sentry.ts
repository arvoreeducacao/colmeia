import { z } from 'zod'
import { getJson, httpsBase, MAX_PAGES, tooManyPages } from './http.js'
import type { AccountReader, ExternalAccount } from './types.js'

export type SentryReaderConfig = { baseUrl: string; org: string; token: string }

const DEFAULT_URL = 'https://sentry.io'

const pageSchema = z.array(
  z.object({
    id: z.string().optional(),
    email: z.string().nullish(),
    name: z.string().nullish(),
    pending: z.boolean().optional(),
    user: z
      .object({
        id: z.string().optional(),
        email: z.string().nullish(),
        name: z.string().nullish(),
        isActive: z.boolean().optional(),
      })
      .nullish(),
  }),
)

export function sentryConfigOf(env: NodeJS.ProcessEnv): SentryReaderConfig | null {
  const { SENTRY_ORG, SENTRY_AUTH_TOKEN } = env
  if (!SENTRY_ORG || !SENTRY_AUTH_TOKEN) return null
  return {
    baseUrl: httpsBase(env.SENTRY_URL || DEFAULT_URL, 'SENTRY_URL'),
    org: SENTRY_ORG,
    token: SENTRY_AUTH_TOKEN,
  }
}

export function nextCursor(link: string | null): string | null {
  if (!link) return null
  for (const part of link.split(',')) {
    if (!/rel="next"/.test(part) || !/results="true"/.test(part)) continue
    return /cursor="([^"]+)"/.exec(part)?.[1] ?? null
  }
  return null
}

export function createSentryReader(config: SentryReaderConfig, fetcher: typeof fetch = fetch): AccountReader {
  return {
    systemId: 'sentry',
    async read() {
      const accounts: ExternalAccount[] = []
      let cursor: string | null = null
      for (let page = 0; page < MAX_PAGES; page++) {
        const query = new URLSearchParams()
        if (cursor) query.set('cursor', cursor)
        const { data, headers } = await getJson({
          system: 'sentry',
          step: 'members',
          url: `${config.baseUrl}/api/0/organizations/${encodeURIComponent(config.org)}/members/?${query}`,
          headers: { authorization: `Bearer ${config.token}` },
          schema: pageSchema,
          fetcher,
        })
        for (const member of data) {
          const emails = [
            ...new Set([member.user?.email, member.email].filter((email): email is string => Boolean(email))),
          ]
          accounts.push({
            id: member.id ?? member.user?.id ?? emails[0] ?? '',
            emails,
            name: member.user?.name || member.name || null,
            login: null,
            active: !member.pending && member.user?.isActive !== false,
          })
        }
        const next = nextCursor(headers.get('link'))
        if (!next || next === cursor) return accounts
        cursor = next
      }
      throw tooManyPages('sentry', 'members')
    },
  }
}
