import type { OutboundMessage } from '../ports.js'

export type GmailCredentials = {
  clientId: string
  clientSecret: string
  refreshToken: string
  mailbox: string
}

export type ThreadMessage = {
  id: string
  from: string
  text: string
  sentAt: string | null
  subject: string | null
  messageId: string | null
  automatic: boolean
}

export class GmailAuthError extends Error {
  constructor(readonly status: number) {
    super(`gmail token failed with status ${status}`)
  }
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'

const encodeHeader = (value: string) =>
  /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`

export function mimeMessage(from: string, message: OutboundMessage): string {
  return [
    `From: ${from}`,
    `To: ${message.to}`,
    `Subject: ${encodeHeader(message.subject ?? '')}`,
    ...(message.headers ?? []).map((header) => `${header.name}: ${header.value.replace(/[\r\n]/g, '')}`),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(message.body).toString('base64'),
  ].join('\r\n')
}

type GmailPart = {
  mimeType?: string
  body?: { data?: string }
  parts?: GmailPart[]
  headers?: { name: string; value: string }[]
}

function plainText(part: GmailPart | undefined): string | undefined {
  if (!part) return undefined
  if (part.mimeType === 'text/plain' && part.body?.data) {
    return Buffer.from(part.body.data, 'base64url').toString('utf8')
  }
  for (const child of part.parts ?? []) {
    const found = plainText(child)
    if (found) return found
  }
  return undefined
}

export function replyText(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const quoteStart = lines.findIndex(
    (line) => line.startsWith('>') || /^(On|Em) .+(wrote|escreveu):$/.test(line.trim()),
  )
  return (quoteStart === -1 ? lines : lines.slice(0, quoteStart)).join('\n').trim()
}

const AUTOMATIC_SENDER = /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/

export function isAutomatic(headers: { name: string; value: string }[], from: string): boolean {
  const value = (name: string) =>
    headers
      .find((h) => h.name.toLowerCase() === name)
      ?.value.trim()
      .toLowerCase() ?? null
  const submitted = value('auto-submitted')
  if (submitted && submitted !== 'no') return true
  if (value('x-autoreply') || value('x-autorespond') || value('x-auto-response-suppress')) return true
  if (['bulk', 'auto_reply', 'junk', 'list'].includes(value('precedence') ?? '')) return true
  if ((value('content-type') ?? '').startsWith('multipart/report')) return true
  return AUTOMATIC_SENDER.test(from)
}

export function addressOf(header: string): string {
  const match = header.match(/<([^>]+)>/)
  return (match ? match[1] : header).trim().toLowerCase()
}

export function createGmail(
  credentials: GmailCredentials,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
) {
  let cached: { token: string; expiresAt: number } | undefined
  const token = async () => {
    if (cached && cached.expiresAt > now() + 60_000) return cached.token
    const response = await fetcher('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        refresh_token: credentials.refreshToken,
      }),
    })
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number }
    if (!response.ok || !body.access_token) throw new GmailAuthError(response.status)
    cached = { token: body.access_token, expiresAt: now() + (body.expires_in ?? 3600) * 1000 }
    return cached.token
  }
  const call = async <T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
    const response = await fetcher(`${API}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${await token()}`,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    })
    if (!response.ok) throw new Error(`gmail ${path.split('?')[0]} failed with status ${response.status}`)
    return (await response.json()) as T
  }

  return {
    async send(message: OutboundMessage, threadId?: string): Promise<{ id: string; threadId: string }> {
      const raw = Buffer.from(mimeMessage(credentials.mailbox, message)).toString('base64url')
      return call<{ id: string; threadId: string }>('/messages/send', {
        method: 'POST',
        body: threadId ? { raw, threadId } : { raw },
      })
    },
    async thread(threadId: string): Promise<ThreadMessage[]> {
      const thread = await call<{ messages?: { id: string; internalDate?: string; payload?: GmailPart }[] }>(
        `/threads/${encodeURIComponent(threadId)}?format=full`,
      )
      return (thread.messages ?? []).flatMap((message) => {
        const headers = message.payload?.headers ?? []
        const header = (name: string) => headers.find((h) => h.name.toLowerCase() === name)?.value ?? null
        const from = header('from')
        const text = replyText(plainText(message.payload) ?? '')
        const at = Number(message.internalDate)
        const sentAt = Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null
        if (!from || !text) return []
        const address = addressOf(from)
        return [
          {
            id: message.id,
            from: address,
            text,
            sentAt,
            subject: header('subject'),
            messageId: header('message-id'),
            automatic: isAutomatic(headers, address),
          },
        ]
      })
    },
  }
}

export type Gmail = ReturnType<typeof createGmail>
