import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { createTokenCipher } from './channels/token-cipher.js'
import { GMAIL_READ, GMAIL_SEND } from './mailboxes.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

const idToken = (email: string) =>
  ['header', Buffer.from(JSON.stringify({ email, email_verified: true })).toString('base64url'), 'sig'].join(
    '.',
  )

function googleFake() {
  const calls: { url: string; body: string }[] = []
  const state = { account: 'otavio@example.com', scope: `openid email ${GMAIL_SEND} ${GMAIL_READ}` }
  const reply = Buffer.from('Só posso remoto.\n\nEm ter., Otavio escreveu:\n> Oi').toString('base64url')
  const fetcher = (async (url: string, init: RequestInit) => {
    const body = String(init.body ?? '')
    calls.push({ url, body })
    const form = new URLSearchParams(body)
    const json =
      url.endsWith('/token') && form.get('grant_type') === 'authorization_code'
        ? { refresh_token: 'refresh-1', id_token: idToken(state.account), scope: state.scope }
        : url.endsWith('/token')
          ? { access_token: 'access', expires_in: 3600 }
          : url.includes('/messages/send')
            ? { id: `sent-${calls.length}`, threadId: 'thread-1' }
            : url.includes('/threads/thread-1')
              ? {
                  messages: [
                    {
                      id: 'sent-x',
                      payload: {
                        headers: [{ name: 'From', value: 'Otavio <otavio@example.com>' }],
                        mimeType: 'text/plain',
                        body: { data: Buffer.from('Oi, Leo').toString('base64url') },
                      },
                    },
                    {
                      id: 'by-hand-1',
                      internalDate: '1797300000000',
                      payload: {
                        headers: [{ name: 'From', value: 'Otavio <otavio@example.com>' }],
                        mimeType: 'text/plain',
                        body: {
                          data: Buffer.from('Leo, aqui é o Otavio. Te ligo amanhã.').toString('base64url'),
                        },
                      },
                    },
                    {
                      id: 'reply-1',
                      payload: {
                        headers: [{ name: 'From', value: 'Leo Reis <leo@example.com>' }],
                        mimeType: 'text/plain',
                        body: { data: reply },
                      },
                    },
                  ],
                }
              : {}
    return new Response(JSON.stringify(json), { status: 200 })
  }) as unknown as typeof fetch
  return { calls, state, fetcher }
}

describe.skipIf(!testDatabaseUrl)(
  'a person of the people team each opening writes from the Gmail of the person who opened it',
  () => {
    let h: Harness
    let opening: { id: string; slug: string }
    const google = googleFake()
    const cipher = createTokenCipher(randomBytes(32).toString('base64'))

    const visit = (as: string, path: string, nonce?: string) =>
      h.app.request(`/api/recruiting/mailbox${path}`, {
        headers: {
          cookie: [h.cookie(as), nonce && `colmeia_mailbox_state=${nonce}`].filter(Boolean).join('; '),
        },
      })

    const connect = async (as: string) => {
      const started = await visit(as, '/connect')
      const location = new URL(started.headers.get('location') ?? '')
      const nonce = /colmeia_mailbox_state=([^;]+)/.exec(started.headers.get('set-cookie') ?? '')?.[1]
      return { started, location, nonce, state: location.searchParams.get('state') ?? '' }
    }

    beforeAll(async () => {
      h = await createHarness(
        {},
        {
          mailbox: {
            clientId: 'client-id',
            clientSecret: 'client-secret',
            baseUrl: 'https://people.example.com',
            stateSecret: 'b'.repeat(32),
            cipher,
            domain: 'example.com',
          },
          fetch: google.fetcher,
        },
      )
      opening = await h.openOpening()
    }, 30_000)

    afterAll(async () => {
      await h.close()
    })

    it('asks Google only for sending and reading, as that person', async () => {
      expect((await h.call(people.manager, 'GET', '/mailbox')).body).toMatchObject({
        available: true,
        connected: false,
      })
      const { started, location } = await connect(people.manager)
      expect(started.status).toBe(302)
      expect(location.origin).toBe('https://accounts.google.com')
      expect(Object.fromEntries(location.searchParams)).toMatchObject({
        client_id: 'client-id',
        redirect_uri: 'https://people.example.com/api/recruiting/mailbox/callback',
        scope: `openid email ${GMAIL_SEND} ${GMAIL_READ}`,
        access_type: 'offline',
        login_hint: 'otavio@example.com',
        hd: 'example.com',
      })
    })

    it('refuses a forged return, another account and a missing scope', async () => {
      const forged = await connect(people.manager)
      const wrongNonce = await visit(people.manager, `/callback?code=c&state=${forged.state}`, 'other')
      expect(wrongNonce.headers.get('location')).toBe('/?mailbox=invalid_state')

      google.state.account = 'someone@example.com'
      const other = await connect(people.manager)
      const otherAccount = await visit(people.manager, `/callback?code=c&state=${other.state}`, other.nonce)
      expect(otherAccount.headers.get('location')).toBe('/?mailbox=other_account')

      google.state.account = 'otavio@example.com'
      google.state.scope = `openid email ${GMAIL_SEND}`
      const partial = await connect(people.manager)
      const missing = await visit(people.manager, `/callback?code=c&state=${partial.state}`, partial.nonce)
      expect(missing.headers.get('location')).toBe('/?mailbox=missing_scope')
      google.state.scope = `openid email ${GMAIL_SEND} ${GMAIL_READ}`
      expect((await h.call(people.manager, 'GET', '/mailbox')).body.connected).toBe(false)
    })

    it('says on the application that the e-mail did not go out while the opener has no Gmail', async () => {
      await h.apply(opening.slug, candidate('Bia Lima', 'bia@example.com', { phone: null }))
      const bia = await h.applicationIdOf('bia@example.com')
      await h.recruiting.screening.screenPending()
      expect(google.calls.filter((c) => c.url.includes('/messages/send'))).toEqual([])
      const record = await h.call(people.peopleTeam, 'GET', `/applications/${bia}/record`)
      expect(record.body.events.map((e: { type: string }) => e.type)).toContain('contact_failed')
    }, 30_000)

    it('keeps only the sealed token and shows the person the mailbox is connected', async () => {
      const { state, nonce } = await connect(people.manager)
      const done = await visit(people.manager, `/callback?code=c&state=${state}`, nonce)
      expect(done.headers.get('location')).toBe('/?mailbox=connected')
      const { rows } = await h.pool.query<{ refresh_token_cipher: string }>(
        'SELECT refresh_token_cipher FROM recruiting_mailboxes',
      )
      expect(rows[0]?.refresh_token_cipher).not.toContain('refresh-1')
      expect(cipher.decrypt(rows[0]?.refresh_token_cipher ?? '')).toBe('refresh-1')
      expect((await h.call(people.manager, 'GET', '/mailbox')).body).toMatchObject({
        connected: true,
        email: 'otavio@example.com',
        needsReconnect: false,
      })
    })

    it('writes to the candidate from that Gmail and reads the answer in the same thread', async () => {
      await h.apply(opening.slug, candidate('Leo Reis', 'leo@example.com', { phone: null }))
      const leo = await h.applicationIdOf('leo@example.com')
      await h.recruiting.screening.screenPending()
      expect(h.messenger.sent.filter((m) => m.channel === 'email')).toEqual([])
      const sent = google.calls.filter((c) => c.url.includes('/messages/send'))
      expect(sent.length).toBeGreaterThan(0)
      const raw = Buffer.from(JSON.parse(sent[0]?.body ?? '{}').raw, 'base64url').toString()
      expect(raw).toContain('From: otavio@example.com')
      expect(raw).toContain('To: leo@example.com')

      expect(await h.recruiting.readReplies()).toBe(1)
      expect(await h.recruiting.readReplies()).toBe(0)
      const record = await h.call(people.peopleTeam, 'GET', `/applications/${leo}/record`)
      expect(
        record.body.messages.find((m: { direction: string }) => m.direction === 'inbound'),
      ).toMatchObject({
        body: 'Só posso remoto.',
        externalId: `gmail:${people.manager}:thread-1:reply-1`,
      })
      expect(
        record.body.messages.find((m: { externalId: string }) => m.externalId.endsWith(':by-hand-1')),
      ).toMatchObject({
        direction: 'outbound',
        sentBy: people.manager,
        body: 'Leo, aqui é o Otavio. Te ligo amanhã.',
      })
      expect(record.body.application.status).toBe('active')
      const agentReplies = h.gateway.calls.filter((c) => c.prompt.includes('Só posso remoto'))
      expect(agentReplies).toEqual([])
    }, 30_000)

    it('lets the person disconnect, which revokes the consent at Google', async () => {
      const response = await h.app.request('/api/recruiting/mailbox/disconnect', {
        method: 'POST',
        headers: { cookie: h.cookie(people.manager) },
      })
      expect(await response.json()).toEqual({ disconnected: true })
      const revoked = google.calls.find((c) => c.url.endsWith('/revoke'))
      expect(new URLSearchParams(revoked?.body).get('token')).toBe('refresh-1')
      expect((await h.call(people.manager, 'GET', '/mailbox')).body.connected).toBe(false)
    })
  },
)
