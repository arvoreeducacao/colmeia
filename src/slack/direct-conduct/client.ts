import { z } from 'zod'
import { SlackApiError } from '../web-api.js'

export type DirectChannel = { id: string; kind: 'im' | 'mpim'; user: string | null }

export type DirectMessage = { ts: string; user: string; text: string; earlier?: boolean }

export type DirectReader = {
  whoami(token: string): Promise<string | null>
  channels(token: string): Promise<DirectChannel[]>
  members(token: string, channel: string): Promise<string[]>
  messages(token: string, channel: string, from: number, until: number): Promise<DirectMessage[]>
}

export type DirectReaderOptions = {
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  maxRetries?: number
  maxWaitMs?: number
}

export const INVALID_TOKEN_CODES: ReadonlySet<string> = new Set([
  'invalid_auth',
  'not_authed',
  'token_revoked',
  'token_expired',
  'account_inactive',
])

const PAGE = '200'
const MAX_PAGES = 200

const pageSchema = z
  .object({ response_metadata: z.object({ next_cursor: z.string().optional() }).loose().optional() })
  .loose()

const channelsSchema = z.array(
  z
    .object({
      id: z.string(),
      is_im: z.boolean().optional(),
      is_mpim: z.boolean().optional(),
      is_user_deleted: z.boolean().optional(),
      user: z.string().optional(),
    })
    .loose(),
)

const messagesSchema = z.array(
  z
    .object({
      ts: z.string(),
      user: z.string().optional(),
      text: z.string().optional(),
      subtype: z.string().optional(),
      thread_ts: z.string().optional(),
      reply_count: z.number().optional(),
      latest_reply: z.string().optional(),
    })
    .loose(),
)

const ordinarySubtypes: ReadonlySet<string | undefined> = new Set([
  undefined,
  'thread_broadcast',
  'file_share',
  'me_message',
])

const seconds = (value: number) => (value / 1000).toFixed(6)

const THREAD_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000

type RawMessage = z.infer<typeof messagesSchema>[number]

export function createDirectReader(options: DirectReaderOptions = {}): DirectReader {
  const request = options.fetch ?? fetch
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const maxRetries = options.maxRetries ?? 5
  const maxWaitMs = options.maxWaitMs ?? 120_000

  const call = async (
    token: string,
    method: string,
    params: Record<string, string>,
  ): Promise<Record<string, unknown>> => {
    for (let attempt = 0; ; attempt++) {
      const response = await request(`https://slack.com/api/${method}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
        signal: AbortSignal.timeout(20_000),
      })
      if (response.status === 429) {
        if (attempt >= maxRetries) throw new SlackApiError(method, 'http_429')
        const asked = Number(response.headers.get('retry-after'))
        const wait = Number.isFinite(asked) && asked > 0 ? asked * 1000 : 2 ** attempt * 1000
        await sleep(Math.min(wait, maxWaitMs))
        continue
      }
      if (!response.ok) throw new SlackApiError(method, `http_${response.status}`)
      const body = (await response.json()) as Record<string, unknown>
      if (body.ok !== true)
        throw new SlackApiError(method, typeof body.error === 'string' ? body.error : 'unknown')
      return body
    }
  }

  const paged = async (
    token: string,
    method: string,
    params: Record<string, string>,
    key: string,
  ): Promise<unknown[]> => {
    const items: unknown[] = []
    let cursor = ''
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await call(token, method, { ...params, limit: PAGE, ...(cursor ? { cursor } : {}) })
      const found = body[key]
      if (Array.isArray(found)) items.push(...found)
      cursor = pageSchema.parse(body).response_metadata?.next_cursor ?? ''
      if (!cursor) return items
    }
    throw new SlackApiError(method, 'too_many_pages')
  }

  const ordinary = (item: RawMessage, earlier: boolean): DirectMessage | null => {
    const text = item.text?.trim()
    if (!item.user || !text || !ordinarySubtypes.has(item.subtype)) return null
    return { ts: item.ts, user: item.user, text, earlier }
  }

  const within = (ts: string, from: number, until: number) => {
    const at = Number(ts) * 1000
    return at >= from && at < until
  }

  return {
    async whoami(token) {
      try {
        const body = await call(token, 'auth.test', {})
        return typeof body.user_id === 'string' ? body.user_id : null
      } catch (error) {
        if (error instanceof SlackApiError && INVALID_TOKEN_CODES.has(error.code)) return null
        throw error
      }
    },
    async channels(token) {
      const found = channelsSchema.parse(
        await paged(token, 'conversations.list', { types: 'im,mpim', exclude_archived: 'true' }, 'channels'),
      )
      return found.flatMap((channel): DirectChannel[] => {
        if (channel.is_mpim) return [{ id: channel.id, kind: 'mpim', user: null }]
        if (channel.is_im && channel.user && !channel.is_user_deleted)
          return [{ id: channel.id, kind: 'im', user: channel.user }]
        return []
      })
    },
    async members(token, channel) {
      const found = await paged(token, 'conversations.members', { channel }, 'members')
      return z.array(z.string()).parse(found)
    },
    async messages(token, channel, from, until) {
      const history = messagesSchema.parse(
        await paged(
          token,
          'conversations.history',
          {
            channel,
            oldest: seconds(from - THREAD_LOOKBACK_MS),
            latest: seconds(until),
            inclusive: 'true',
          },
          'messages',
        ),
      )
      const collected = new Map<string, DirectMessage>()
      for (const message of history) {
        if (!within(message.ts, from, until)) continue
        const kept = ordinary(message, false)
        if (kept) collected.set(kept.ts, kept)
      }
      for (const parent of history) {
        if (!parent.reply_count || parent.thread_ts !== parent.ts) continue
        if (parent.latest_reply && Number(parent.latest_reply) * 1000 < from) continue
        const replies = messagesSchema.parse(
          await paged(
            token,
            'conversations.replies',
            { channel, ts: parent.ts, oldest: seconds(from), latest: seconds(until), inclusive: 'true' },
            'messages',
          ),
        )
        let answered = false
        for (const reply of replies) {
          if (reply.ts === parent.ts || !within(reply.ts, from, until)) continue
          const kept = ordinary(reply, false)
          if (!kept) continue
          collected.set(kept.ts, kept)
          answered = true
        }
        if (!answered || collected.has(parent.ts)) continue
        const context = ordinary(parent, true)
        if (context) collected.set(context.ts, context)
      }
      return [...collected.values()].sort((a, b) => Number(a.ts) - Number(b.ts))
    },
  }
}
