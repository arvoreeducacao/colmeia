import { z } from 'zod'
import { callSlack } from '../slack/web-api.js'
import type { AccountReader, ExternalAccount } from './types.js'

const pageSchema = z.object({
  members: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().optional(),
        real_name: z.string().optional(),
        deleted: z.boolean().optional(),
        is_bot: z.boolean().optional(),
        is_app_user: z.boolean().optional(),
        is_restricted: z.boolean().optional(),
        is_ultra_restricted: z.boolean().optional(),
        profile: z
          .object({
            email: z.string().optional(),
            real_name: z.string().optional(),
            title: z.string().optional(),
          })
          .optional(),
      }),
    )
    .default([]),
  response_metadata: z.object({ next_cursor: z.string().optional() }).optional(),
})

const SLACKBOT = 'USLACKBOT'

export function createSlackReader(botToken: string, fetcher: typeof fetch = fetch): AccountReader {
  return {
    systemId: 'slack',
    async read() {
      const accounts: ExternalAccount[] = []
      let cursor = ''
      do {
        const body = new URLSearchParams({ limit: '200' })
        if (cursor) body.set('cursor', cursor)
        const page = pageSchema.parse(await callSlack(fetcher, botToken, 'users.list', body, 20_000))
        for (const member of page.members) {
          if (member.is_bot || member.is_app_user || member.id === SLACKBOT) continue
          accounts.push({
            id: member.id,
            emails: member.profile?.email ? [member.profile.email] : [],
            name: member.profile?.real_name || member.real_name || null,
            login: member.name ?? null,
            active: !member.deleted,
            title: member.profile?.title || null,
            guest: member.is_restricted === true || member.is_ultra_restricted === true,
          })
        }
        cursor = page.response_metadata?.next_cursor ?? ''
      } while (cursor)
      return accounts
    },
  }
}
