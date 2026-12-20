import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { Pool } from '../../db/pool.js'

export type LinkedInConfig = {
  baseUrl: string
  token: string
  webhookSecret: string
  access?: { clientId: string; clientSecret: string } | null
}

export class LinkedInLimitError extends Error {
  constructor(
    readonly scope: string,
    readonly retryAt: string | null,
  ) {
    super(`linkedin limit reached: ${scope}`)
    this.name = 'LinkedInLimitError'
  }
}

export class LinkedInNotConnectedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LinkedInNotConnectedError'
  }
}

export class LinkedInSessionError extends Error {
  constructor() {
    super('the linkedin session of this account needs a new login')
    this.name = 'LinkedInSessionError'
  }
}

export class LinkedInUnavailableError extends Error {
  constructor(status: number) {
    super(`linkedin service answered ${status}`)
    this.name = 'LinkedInUnavailableError'
  }
}

export type LinkedInHit = {
  name: string
  headline: string | null
  location: string | null
  profileUrl: string
}

const hitSchema = z.object({
  name: z.string().nullable(),
  subtitle: z.string().nullable().optional(),
  detail: z.string().nullable().optional(),
  url: z.string().nullable(),
})

const sendSchema = z.object({ status: z.enum(['sent', 'already_sent']) })

const budgetSchema = z.object({
  invitesRemainingToday: z.number(),
  invitesRemainingThisWeek: z.number(),
})

export const linkedInEventSchema = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('linkedin_connected'),
    account: z.string().min(1),
    ownerEmail: z.string().nullable(),
  }),
  z.object({
    event: z.literal('linkedin_reply'),
    account: z.string().min(1),
    participant: z.string(),
    snippet: z.string(),
    ref: z.string().nullable(),
    profileUrl: z.string().nullable(),
  }),
])
export type LinkedInEvent = z.infer<typeof linkedInEventSchema>

const profilePath = (url: string) => {
  try {
    const parsed = new URL(url)
    if (!/(^|\.)linkedin\.com$/i.test(parsed.hostname) || !parsed.pathname.startsWith('/in/')) return null
    return `https://www.linkedin.com${parsed.pathname.replace(/\/+$/, '')}/`
  } catch {
    return null
  }
}

export const linkedInProfile = profilePath

export class LinkedInClient {
  private readonly baseUrl: string

  constructor(
    private readonly config: LinkedInConfig,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '')
  }

  private async call(path: string, body: unknown, timeoutMs = 120_000): Promise<unknown> {
    const response = await this.fetcher(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.config.token}`,
        ...(this.config.access
          ? {
              'cf-access-client-id': this.config.access.clientId,
              'cf-access-client-secret': this.config.access.clientSecret,
            }
          : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const payload = (await response.json().catch(() => ({}))) as {
      data?: unknown
      error?: string
      scope?: string
      retryAt?: string
    }
    if (response.status === 429)
      throw new LinkedInLimitError(payload.scope ?? 'unknown', payload.retryAt ?? null)
    if (response.status === 422) throw new LinkedInNotConnectedError(payload.error ?? 'not sent')
    if (response.status === 503) throw new LinkedInSessionError()
    if (!response.ok) throw new LinkedInUnavailableError(response.status)
    return 'data' in payload ? payload.data : payload
  }

  async loginLink(ownerEmail: string): Promise<{ url: string; expiresAt: string | null }> {
    const result = z
      .object({ url: z.url(), expiresAt: z.string().nullable().optional() })
      .parse(await this.call('/login-link', { ownerEmail }, 30_000))
    return { url: result.url, expiresAt: result.expiresAt ?? null }
  }

  async searchPeople(input: {
    account: string
    keywords: string
    location?: string
    limit: number
  }): Promise<LinkedInHit[]> {
    const hits = z.array(hitSchema).parse(await this.call('/tools/search_people', input))
    return hits.flatMap((hit) => {
      const profileUrl = hit.url ? profilePath(hit.url) : null
      if (!hit.name || !profileUrl) return []
      return [
        {
          name: hit.name.trim(),
          headline: hit.subtitle?.trim() || null,
          location: hit.detail?.trim() || null,
          profileUrl,
        },
      ]
    })
  }

  async sendInvite(input: {
    account: string
    profile: string
    note: string
    idempotencyKey: string
    ref: string
  }): Promise<'sent' | 'already_sent'> {
    return sendSchema.parse(await this.call('/tools/send_connection_invite', input)).status
  }

  async sendMessage(input: {
    account: string
    profile: string
    text: string
    idempotencyKey: string
    ref: string
  }): Promise<'sent' | 'already_sent'> {
    return sendSchema.parse(await this.call('/tools/send_message', input)).status
  }

  async sessionStatus(account: string): Promise<LinkedInSession> {
    const status = sessionSchema.parse(await this.call('/tools/get_session_status', { account }, 5_000))
    const profileUrl = status.profile ? profilePath(status.profile.url) : null
    return {
      state: status.state,
      lastOkAt: status.lastOkAt,
      lastFailedAt: status.lastFailedAt,
      failingSince: status.failingSince ?? null,
      profile: status.profile && profileUrl ? { name: status.profile.name, url: profileUrl } : null,
    }
  }

  async inviteRoom(account: string): Promise<number> {
    const budget = budgetSchema.parse(await this.call('/tools/get_send_budget', { account }, 15_000))
    return Math.min(budget.invitesRemainingToday, budget.invitesRemainingThisWeek)
  }

  verify(body: string, signature: string | undefined): boolean {
    if (!signature) return false
    const expected = Buffer.from(createHmac('sha256', this.config.webhookSecret).update(body).digest('hex'))
    const given = Buffer.from(signature)
    return expected.length === given.length && timingSafeEqual(expected, given)
  }
}

const sessionSchema = z.object({
  state: z.enum(['ok', 'down', 'unknown']),
  lastOkAt: z.string().nullable(),
  lastFailedAt: z.string().nullable(),
  failingSince: z.string().nullable().optional(),
  profile: z
    .object({ name: z.string().min(1), url: z.string() })
    .nullable()
    .optional(),
})

const WATCH_TIME_ZONE = 'America/Sao_Paulo'
const WATCH_START_HOUR = 8
const WATCH_END_HOUR = 20
const WATCH_STEP_MINUTES = 10
const MAX_UNWATCHED_MINUTES = 120
const watchHour = new Intl.DateTimeFormat('en-US', {
  timeZone: WATCH_TIME_ZONE,
  hour: 'numeric',
  hourCycle: 'h23',
})

export function watchedMinutesSince(since: Date, now: Date): number {
  const step = WATCH_STEP_MINUTES * 60_000
  let watched = 0
  for (let at = since.getTime(); at < now.getTime() && watched <= MAX_UNWATCHED_MINUTES; at += step) {
    const hour = Number(watchHour.format(new Date(at)))
    if (hour >= WATCH_START_HOUR && hour < WATCH_END_HOUR) watched += WATCH_STEP_MINUTES
  }
  return watched
}

export function confirmedSession(session: LinkedInSession, now: Date): LinkedInSession {
  if (session.state !== 'ok') return session
  const lastOk = session.lastOkAt ? new Date(session.lastOkAt) : null
  if (!lastOk || Number.isNaN(lastOk.getTime())) return { ...session, state: 'unknown' }
  return watchedMinutesSince(lastOk, now) > MAX_UNWATCHED_MINUTES ? { ...session, state: 'unknown' } : session
}

export type LinkedInSession = {
  state: 'ok' | 'down' | 'unknown'
  lastOkAt: string | null
  lastFailedAt: string | null
  failingSince: string | null
  profile: { name: string; url: string } | null
}

export type LinkedInAccountStatus = 'connecting' | 'active' | 'disconnected'
export type LinkedInAccount = {
  personId: string
  account: string | null
  status: LinkedInAccountStatus
  connectedAt: string | null
}

type AccountRow = {
  person_id: string
  account: string | null
  status: LinkedInAccountStatus
  connected_at: Date | null
}

const fromRow = (row: AccountRow): LinkedInAccount => ({
  personId: row.person_id,
  account: row.account,
  status: row.status,
  connectedAt: row.connected_at ? row.connected_at.toISOString() : null,
})

export class LinkedInAccountStore {
  constructor(private readonly pool: Pool) {}

  async get(personId: string): Promise<LinkedInAccount | undefined> {
    const { rows } = await this.pool.query<AccountRow & { expired: boolean }>(
      `SELECT *, (status = 'connecting' AND requested_at < now() - interval '20 minutes') AS expired
         FROM recruiting_linkedin_accounts WHERE person_id = $1`,
      [personId],
    )
    const row = rows[0]
    if (!row) return undefined
    if (!row.expired) return fromRow(row)
    return row.connected_at ? fromRow({ ...row, status: 'disconnected' }) : undefined
  }

  async connecting(personId: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO recruiting_linkedin_accounts (person_id, status) VALUES ($1, 'connecting')
       ON CONFLICT (person_id) DO UPDATE SET
         status = CASE WHEN recruiting_linkedin_accounts.status = 'active' THEN 'active' ELSE 'connecting' END,
         requested_at = now(), updated_at = now()`,
      [personId],
    )
  }

  async activate(personId: string, account: string): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_linkedin_accounts SET account = NULL WHERE account = $1 AND person_id <> $2',
      [account, personId],
    )
    await this.pool.query(
      `INSERT INTO recruiting_linkedin_accounts (person_id, account, status, connected_at) VALUES ($1, $2, 'active', now())
       ON CONFLICT (person_id) DO UPDATE SET account = $2, status = 'active', connected_at = now(), updated_at = now()`,
      [personId, account],
    )
  }

  async disconnect(personId: string): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_linkedin_accounts SET status = 'disconnected', updated_at = now() WHERE person_id = $1`,
      [personId],
    )
  }

  async release(personId: string): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_linkedin_accounts SET status = 'disconnected', connected_at = NULL, updated_at = now()
        WHERE person_id = $1`,
      [personId],
    )
  }

  async byAccount(account: string): Promise<LinkedInAccount | undefined> {
    const { rows } = await this.pool.query<AccountRow>(
      'SELECT * FROM recruiting_linkedin_accounts WHERE account = $1',
      [account],
    )
    return rows[0] ? fromRow(rows[0]) : undefined
  }
}
