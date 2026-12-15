import type { CandidateMessenger, OutboundMessage } from '../ports.js'

export type GmailConfig = { clientId: string; clientSecret: string; refreshToken: string; mailbox: string }

export type InboundEmail = { id: string; from: string; text: string }

export function loadGmailConfig(env: NodeJS.ProcessEnv = process.env): GmailConfig | undefined {
  const clientId = env.RECRUITING_MAIL_CLIENT_ID
  const clientSecret = env.RECRUITING_MAIL_CLIENT_SECRET
  const refreshToken = env.RECRUITING_MAIL_REFRESH_TOKEN
  const mailbox = env.RECRUITING_MAILBOX
  if (!clientId || !clientSecret || !refreshToken || !mailbox) return undefined
  return { clientId, clientSecret, refreshToken, mailbox }
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'

const encodeHeader = (value: string) =>
  /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`

export function mimeMessage(from: string, message: OutboundMessage): string {
  return [
    `From: ${from}`,
    `To: ${message.to}`,
    `Subject: ${encodeHeader(message.subject ?? '')}`,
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

export function addressOf(header: string): string {
  const match = header.match(/<([^>]+)>/)
  return (match ? match[1] : header).trim().toLowerCase()
}

export function createGmail(
  config: GmailConfig,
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
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
      }),
    })
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number }
    if (!response.ok || !body.access_token)
      throw new Error(`gmail token failed with status ${response.status}`)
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

  const messenger: CandidateMessenger = {
    async send(message) {
      if (message.channel !== 'email') throw new Error('not an e-mail message')
      const raw = Buffer.from(mimeMessage(config.mailbox, message)).toString('base64url')
      const sent = await call<{ id: string }>('/messages/send', { method: 'POST', body: { raw } })
      return { externalId: sent.id }
    },
  }

  async function unread(): Promise<InboundEmail[]> {
    const list = await call<{ messages?: { id: string }[] }>(
      `/messages?q=${encodeURIComponent('is:unread in:inbox -from:me newer_than:7d')}&maxResults=50`,
    )
    const found: InboundEmail[] = []
    for (const { id } of list.messages ?? []) {
      const message = await call<{ payload?: GmailPart }>(`/messages/${id}?format=full`)
      const from = message.payload?.headers?.find((h) => h.name.toLowerCase() === 'from')?.value
      const text = replyText(plainText(message.payload) ?? '')
      if (from && text) found.push({ id, from: addressOf(from), text })
    }
    return found
  }

  async function markRead(id: string): Promise<void> {
    await call(`/messages/${id}/modify`, { method: 'POST', body: { removeLabelIds: ['UNREAD'] } })
  }

  return { messenger, unread, markRead }
}
