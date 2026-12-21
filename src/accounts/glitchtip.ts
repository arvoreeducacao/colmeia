import { z } from 'zod'
import { accessHeadersOf, getJson, httpsBase, MAX_PAGES, tooManyPages } from './http.js'
import type { AccountReader, ExternalAccount } from './types.js'

export type GlitchtipReaderConfig = {
  baseUrl: string
  org: string
  token: string
  accessHeaders?: Record<string, string>
}

const idSchema = z.union([z.string(), z.number()]).transform(String).optional()

const pageSchema = z.array(
  z.object({
    id: idSchema,
    email: z.string().nullish(),
    name: z.string().nullish(),
    pending: z.boolean().optional(),
    user: z
      .object({
        id: idSchema,
        email: z.string().nullish(),
        name: z.string().nullish(),
        isActive: z.boolean().optional(),
      })
      .nullish(),
  }),
)

export function glitchtipConfigOf(env: NodeJS.ProcessEnv): GlitchtipReaderConfig | null {
  const { GLITCHTIP_URL, GLITCHTIP_ORG, GLITCHTIP_TOKEN } = env
  if (!GLITCHTIP_URL || !GLITCHTIP_ORG || !GLITCHTIP_TOKEN) return null
  return {
    baseUrl: httpsBase(GLITCHTIP_URL, 'GLITCHTIP_URL'),
    org: GLITCHTIP_ORG,
    token: GLITCHTIP_TOKEN,
    accessHeaders: accessHeadersOf(env),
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

export function createGlitchtipReader(
  config: GlitchtipReaderConfig,
  fetcher: typeof fetch = fetch,
): AccountReader {
  return {
    systemId: 'glitchtip',
    async read() {
      const accounts: ExternalAccount[] = []
      let cursor: string | null = null
      for (let page = 0; page < MAX_PAGES; page++) {
        const query = new URLSearchParams()
        if (cursor) query.set('cursor', cursor)
        const { data, headers } = await getJson({
          system: 'glitchtip',
          step: 'members',
          url: `${config.baseUrl}/api/0/organizations/${encodeURIComponent(config.org)}/members/?${query}`,
          headers: { ...config.accessHeaders, authorization: `Bearer ${config.token}` },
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
      throw tooManyPages('glitchtip', 'members')
    },
  }
}
