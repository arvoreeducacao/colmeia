import { z } from 'zod'

export type SlackBlock = Record<string, unknown>

export type SlackMessage = { text: string; blocks?: SlackBlock[] }

export type SlackWebApi = {
  post(channel: string, threadTs: string | null, message: SlackMessage): Promise<{ ts: string }>
  update(channel: string, ts: string, message: SlackMessage): Promise<void>
  userEmail(userId: string): Promise<string | null>
}

export class SlackApiError extends Error {
  constructor(
    readonly method: string,
    readonly code: string,
  ) {
    super(`slack ${method} failed: ${code}`)
    this.name = 'SlackApiError'
  }
}

const okSchema = z.object({ ok: z.boolean(), error: z.string().optional() }).loose()

export async function callSlack(
  fetchFn: typeof fetch,
  token: string,
  method: string,
  body: Record<string, unknown> | URLSearchParams,
  timeoutMs = 10_000,
): Promise<Record<string, unknown>> {
  const form = body instanceof URLSearchParams
  const response = await fetchFn(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8',
    },
    body: form ? body.toString() : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new SlackApiError(method, `http_${response.status}`)
  const parsed = okSchema.parse(await response.json())
  if (!parsed.ok) throw new SlackApiError(method, parsed.error ?? 'unknown')
  return parsed
}

export function createSlackWebApi(botToken: string, fetchFn: typeof fetch = fetch): SlackWebApi {
  const call = (method: string, body: Record<string, unknown> | URLSearchParams) =>
    callSlack(fetchFn, botToken, method, body)
  return {
    async post(channel, threadTs, message) {
      const result = await call('chat.postMessage', {
        channel,
        ...(threadTs ? { thread_ts: threadTs } : {}),
        text: message.text,
        ...(message.blocks ? { blocks: message.blocks } : {}),
        unfurl_links: false,
      })
      return { ts: z.string().parse(result.ts) }
    },
    async update(channel, ts, message) {
      await call('chat.update', {
        channel,
        ts,
        text: message.text,
        ...(message.blocks ? { blocks: message.blocks } : { blocks: [] }),
      })
    },
    async userEmail(userId) {
      const result = await call('users.info', new URLSearchParams({ user: userId }))
      const user = z
        .object({
          deleted: z.boolean().optional(),
          is_bot: z.boolean().optional(),
          profile: z.object({ email: z.string().optional() }).loose().optional(),
        })
        .loose()
        .parse(result.user)
      if (user.deleted || user.is_bot) return null
      return user.profile?.email?.toLowerCase() ?? null
    },
  }
}

export type SlackDirect = {
  userByEmail(email: string): Promise<string | null>
  direct(userId: string, message: SlackMessage): Promise<{ channel: string; ts: string }>
}

export function createSlackDirect(botToken: string, fetchFn: typeof fetch = fetch): SlackDirect {
  const call = (method: string, body: Record<string, unknown> | URLSearchParams) =>
    callSlack(fetchFn, botToken, method, body)
  return {
    async userByEmail(email) {
      try {
        const result = await call('users.lookupByEmail', new URLSearchParams({ email }))
        const user = z
          .object({ id: z.string(), deleted: z.boolean().optional(), is_bot: z.boolean().optional() })
          .loose()
          .parse(result.user)
        return user.deleted || user.is_bot ? null : user.id
      } catch (error) {
        if (error instanceof SlackApiError && error.code === 'users_not_found') return null
        throw error
      }
    },
    async direct(userId, message) {
      const result = await call('chat.postMessage', {
        channel: userId,
        text: message.text,
        ...(message.blocks ? { blocks: message.blocks } : {}),
        unfurl_links: false,
      })
      return { channel: z.string().parse(result.channel), ts: z.string().parse(result.ts) }
    },
  }
}
