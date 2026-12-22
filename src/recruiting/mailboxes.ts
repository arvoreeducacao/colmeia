import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { AuthEnv } from '../auth/middleware.js'
import { newNonce, sameNonce, signState, verifyState } from '../auth/state.js'
import type { CoreStore } from '../core/store.js'
import { createGmail, type Gmail, GmailAuthError, type ThreadMessage } from './channels/gmail.js'
import type { TokenCipher } from './channels/token-cipher.js'
import { type CandidateMessenger, ChannelUnavailableError, type OutboundMessage } from './ports.js'
import type { EmailThread, Mailbox, RecruitingStore } from './store.js'

export type MailboxConfig = {
  clientId: string
  clientSecret: string
  baseUrl: string
  stateSecret: string
  cipher: TokenCipher
  domain?: string
}

export const GMAIL_SEND = 'https://www.googleapis.com/auth/gmail.send'
export const GMAIL_READ = 'https://www.googleapis.com/auth/gmail.readonly'
export const CALLBACK_PATH = '/api/recruiting/mailbox/callback'
const STATE_COOKIE = 'colmeia_mailbox_state'
const OWNER_SETTLE_MS = 2 * 60 * 1000
const THREAD_DAYS = 30

export type EmailReply = {
  body: string
  externalId: string
  sentAt: string | null
  automatic: boolean
  from: string
  sameDomain: boolean
}

export type EmailFacts = { from: string; sentAt: string | null; automatic: boolean; sameDomain: boolean }

const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1).toLowerCase()

export function parseGmailId(externalId: string | null | undefined) {
  const [kind, personId, threadId, messageId] = (externalId ?? '').split(':')
  if (kind !== 'gmail' || !personId || !threadId || !messageId) return undefined
  return { personId, threadId, messageId }
}

const gmailId = (personId: string, threadId: string, messageId: string) =>
  `gmail:${personId}:${threadId}:${messageId}`

function idTokenEmail(idToken: string | undefined): string | undefined {
  const payload = idToken?.split('.')[1]
  if (!payload) return undefined
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
    email?: string
    email_verified?: boolean
  }
  return claims.email_verified === false ? undefined : claims.email?.toLowerCase()
}

export function unavailableMailboxRoutes(): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.get('/', (c) => c.json({ available: false, connected: false }))
  api.all('*', (c) => c.json({ error: 'channel_unavailable' }, 503))
  return api
}

export class Mailboxes {
  private readonly clients = new Map<string, { cipherText: string; gmail: Gmail }>()

  constructor(
    private readonly store: RecruitingStore,
    private readonly core: CoreStore,
    readonly config: MailboxConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private gmailOf(mailbox: Mailbox): Gmail {
    const known = this.clients.get(mailbox.personId)
    if (known?.cipherText === mailbox.refreshTokenCipher) return known.gmail
    const gmail = createGmail(
      {
        clientId: this.config.clientId,
        clientSecret: this.config.clientSecret,
        refreshToken: this.config.cipher.decrypt(mailbox.refreshTokenCipher),
        mailbox: mailbox.email,
      },
      this.fetcher,
    )
    this.clients.set(mailbox.personId, { cipherText: mailbox.refreshTokenCipher, gmail })
    return gmail
  }

  private async senderFor(senderId: string | null | undefined): Promise<Mailbox | undefined> {
    const own = senderId ? await this.store.getMailbox(senderId) : undefined
    return own && !own.lastError ? own : undefined
  }

  async ready(personId: string): Promise<boolean> {
    return (await this.senderFor(personId)) !== undefined
  }

  private async guard<T>(mailbox: Mailbox, work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (error instanceof GmailAuthError) {
        await this.store.setMailboxError(mailbox.personId, 'reconnect')
        this.clients.delete(mailbox.personId)
      }
      throw error
    }
  }

  messenger(): CandidateMessenger {
    return {
      send: async (message) => {
        const mailbox = await this.senderFor(message.senderId)
        if (!mailbox) throw new ChannelUnavailableError('email')
        const previous = parseGmailId(message.thread)
        const threadId = previous?.personId === mailbox.personId ? previous.threadId : undefined
        const outgoing =
          threadId && !message.subject ? await this.answering(mailbox, threadId, message) : message
        const sent = await this.guard(mailbox, () => this.gmailOf(mailbox).send(outgoing, threadId))
        return { externalId: gmailId(mailbox.personId, sent.threadId, sent.id) }
      },
    }
  }

  private async answering(mailbox: Mailbox, threadId: string, message: OutboundMessage) {
    const messages = await this.guard(mailbox, () => this.gmailOf(mailbox).thread(threadId))
    const subject = messages.find((m) => m.subject)?.subject ?? ''
    const last = messages.findLast((m) => m.messageId)?.messageId
    return {
      ...message,
      subject: subject && !/^re:/i.test(subject) ? `Re: ${subject}` : subject,
      headers: last
        ? [
            ...(message.headers ?? []),
            { name: 'In-Reply-To', value: last },
            { name: 'References', value: last },
          ]
        : message.headers,
    }
  }

  async thread(externalId: string): Promise<{ mailbox: string; messages: ThreadMessage[] }> {
    const parsed = parseGmailId(externalId)
    const mailbox = parsed ? await this.store.getMailbox(parsed.personId) : undefined
    if (!parsed || !mailbox || mailbox.lastError) throw new ChannelUnavailableError('email')
    const messages = await this.guard(mailbox, () => this.gmailOf(mailbox).thread(parsed.threadId))
    return {
      mailbox: mailbox.email,
      messages: messages.map((message) => ({
        ...message,
        id: gmailId(parsed.personId, parsed.threadId, message.id),
      })),
    }
  }

  async emailFacts(externalId: string): Promise<EmailFacts | null> {
    const parsed = parseGmailId(externalId)
    if (!parsed) return null
    const { mailbox, messages } = await this.thread(externalId)
    const message = messages.find((m) => m.id === externalId)
    if (!message) return null
    return {
      from: message.from,
      sentAt: message.sentAt,
      automatic: message.automatic,
      sameDomain: domainOf(message.from) === domainOf(mailbox),
    }
  }

  async readReplies(
    receive: (applicationId: string, reply: EmailReply, thread: EmailThread) => Promise<unknown>,
    now: Date = new Date(),
    byOwner?: (
      applicationId: string,
      message: { body: string; externalId: string; personId: string },
      thread: EmailThread,
    ) => Promise<unknown>,
    follows: (thread: EmailThread) => Promise<boolean> = async (thread) => !thread.hired,
  ): Promise<number> {
    let received = 0
    const threads = await this.store.openEmailThreads(new Date(now.getTime() - THREAD_DAYS * 86_400_000))
    for (const thread of threads) {
      const { applicationId, externalId } = thread
      const parsed = parseGmailId(externalId)
      const mailbox = parsed ? await this.store.getMailbox(parsed.personId) : undefined
      if (!parsed || !mailbox || mailbox.lastError) continue
      if (!(await follows(thread))) continue
      const messages = await this.guard(mailbox, () => this.gmailOf(mailbox).thread(parsed.threadId))
      for (const message of messages) {
        const id = gmailId(parsed.personId, parsed.threadId, message.id)
        if (await this.store.hasMessage(id)) continue
        if (message.from === mailbox.email) {
          const settled = message.sentAt && now.getTime() - Date.parse(message.sentAt) > OWNER_SETTLE_MS
          if (byOwner && settled)
            await byOwner(
              applicationId,
              { body: message.text, externalId: id, personId: parsed.personId },
              thread,
            )
          continue
        }
        await receive(
          applicationId,
          {
            body: message.text,
            externalId: id,
            sentAt: message.sentAt,
            automatic: message.automatic,
            from: message.from,
            sameDomain: domainOf(message.from) === domainOf(mailbox.email),
          },
          thread,
        )
        received++
      }
    }
    return received
  }

  routes(): Hono<AuthEnv> {
    const api = new Hono<AuthEnv>()
    const { config } = this
    const baseUrl = config.baseUrl.replace(/\/$/, '')
    const redirectUri = `${baseUrl}${CALLBACK_PATH}`
    const secure = baseUrl.startsWith('https://')
    const done = (result: string) => `/?mailbox=${encodeURIComponent(result)}`

    api.get('/', async (c) => {
      const mailbox = await this.store.getMailbox(c.get('viewer').personId)
      return c.json({
        available: true,
        connected: Boolean(mailbox),
        email: mailbox?.email ?? null,
        connectedAt: mailbox?.connectedAt ?? null,
        needsReconnect: mailbox?.lastError === 'reconnect',
      })
    })

    api.get('/connect', async (c) => {
      const viewer = c.get('viewer')
      const person = await this.core.getPerson(viewer.personId)
      const nonce = newNonce()
      setCookie(c, STATE_COOKIE, nonce, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: 600 })
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      url.searchParams.set('client_id', config.clientId)
      url.searchParams.set('redirect_uri', redirectUri)
      url.searchParams.set('response_type', 'code')
      url.searchParams.set('scope', ['openid', 'email', GMAIL_SEND, GMAIL_READ].join(' '))
      url.searchParams.set('access_type', 'offline')
      url.searchParams.set('prompt', 'consent')
      url.searchParams.set('include_granted_scopes', 'false')
      url.searchParams.set('state', signState(config.stateSecret, nonce, Date.now()))
      if (person?.workEmail) url.searchParams.set('login_hint', person.workEmail)
      if (config.domain) url.searchParams.set('hd', config.domain)
      return c.redirect(url.toString())
    })

    api.get('/callback', async (c) => {
      const viewer = c.get('viewer')
      const code = c.req.query('code')
      const state = c.req.query('state')
      const cookieNonce = getCookie(c, STATE_COOKIE)
      deleteCookie(c, STATE_COOKIE, { path: '/' })
      if (c.req.query('error')) return c.redirect(done('access_denied'))
      const nonce = state ? verifyState(config.stateSecret, state, Date.now()) : undefined
      if (!code || !nonce || !sameNonce(nonce, cookieNonce)) return c.redirect(done('invalid_state'))
      const response = await this.fetcher('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: config.clientId,
          client_secret: config.clientSecret,
          redirect_uri: redirectUri,
        }),
      })
      const tokens = (await response.json().catch(() => ({}))) as {
        refresh_token?: string
        id_token?: string
        scope?: string
      }
      if (!response.ok || !tokens.refresh_token) return c.redirect(done('oauth_failed'))
      const granted = (tokens.scope ?? '').split(' ')
      if (!granted.includes(GMAIL_SEND) || !granted.includes(GMAIL_READ))
        return c.redirect(done('missing_scope'))
      const person = await this.core.getPerson(viewer.personId)
      const email = idTokenEmail(tokens.id_token)
      if (!email || email !== person?.workEmail.toLowerCase()) return c.redirect(done('other_account'))
      await this.store.upsertMailbox({
        personId: viewer.personId,
        email,
        refreshTokenCipher: config.cipher.encrypt(tokens.refresh_token),
        scopes: [GMAIL_SEND, GMAIL_READ].join(' '),
      })
      this.clients.delete(viewer.personId)
      return c.redirect(done('connected'))
    })

    api.post('/disconnect', async (c) => {
      const personId = c.get('viewer').personId
      const mailbox = await this.store.getMailbox(personId)
      if (!mailbox) return c.json({ disconnected: false })
      const token = config.cipher.decrypt(mailbox.refreshTokenCipher)
      await this.fetcher('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      }).catch(() => undefined)
      this.clients.delete(personId)
      return c.json({ disconnected: await this.store.deleteMailbox(personId) })
    })

    return api
  }
}
