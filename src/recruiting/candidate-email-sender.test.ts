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

type FakeMessage = { id: string; from: string; text: string; headers?: { name: string; value: string }[] }

function googleFake() {
  const thread: FakeMessage[] = []
  let order = 0
  const toGmail = (message: FakeMessage) => ({
    id: message.id,
    internalDate: String(Date.now() - 3_600_000 + order++),
    payload: {
      headers: [{ name: 'From', value: message.from }, ...(message.headers ?? [])],
      mimeType: 'text/plain',
      body: { data: Buffer.from(message.text).toString('base64url') },
    },
  })
  const fetcher = (async (url: string, init: RequestInit) => {
    const form = new URLSearchParams(String(init.body ?? ''))
    const json =
      url.endsWith('/token') && form.get('grant_type') === 'authorization_code'
        ? {
            refresh_token: 'refresh-1',
            id_token: idToken('otavio@example.com'),
            scope: `openid email ${GMAIL_SEND} ${GMAIL_READ}`,
          }
        : url.endsWith('/token')
          ? { access_token: 'access', expires_in: 3600 }
          : url.includes('/messages/send')
            ? { id: `sent-${Math.random().toString(36).slice(2)}`, threadId: 'thread-cand' }
            : url.includes('/threads/thread-cand')
              ? { messages: thread.map(toGmail) }
              : { messages: [] }
    return new Response(JSON.stringify(json), { status: 200 })
  }) as unknown as typeof fetch
  return { thread, fetcher }
}

describe.skipIf(!testDatabaseUrl)('who wrote in the e-mail thread of an active candidate', () => {
  let h: Harness
  let leo: string
  const google = googleFake()
  const notices: { personId: string; text: string }[] = []

  const answeredTo = (text: string) => h.gateway.calls.some((call) => call.prompt.includes(text))
  const record = async () => (await h.call(people.peopleTeam, 'GET', `/applications/${leo}/record`)).body
  const inbound = async () =>
    ((await record()).messages as { direction: string; body: string }[])
      .filter((m) => m.direction === 'inbound')
      .map((m) => m.body)

  beforeAll(async () => {
    h = await createHarness(
      {},
      {
        mailbox: {
          clientId: 'client-id',
          clientSecret: 'client-secret',
          baseUrl: 'https://people.example.com',
          stateSecret: 'b'.repeat(32),
          cipher: createTokenCipher(randomBytes(32).toString('base64')),
          domain: 'example.com',
        },
        fetch: google.fetcher,
      },
    )
    const started = await h.app.request('/api/recruiting/mailbox/connect', {
      headers: { cookie: h.cookie(people.manager) },
    })
    const state = new URL(started.headers.get('location') ?? '').searchParams.get('state') ?? ''
    const nonce = /colmeia_mailbox_state=([^;]+)/.exec(started.headers.get('set-cookie') ?? '')?.[1]
    await h.app.request(`/api/recruiting/mailbox/callback?code=c&state=${state}`, {
      headers: { cookie: `${h.cookie(people.manager)}; colmeia_mailbox_state=${nonce}` },
    })
    const opening = await h.openOpening()
    await h.apply(opening.slug, candidate('Leo Reis', 'leo@candidate.example.org', { phone: null }))
    leo = await h.applicationIdOf('leo@candidate.example.org')
    await h.recruiting.screening.screenPending()
    h.recruiting.conversation.onCandidateNotice(async (personId, text) => {
      notices.push({ personId, text })
    })
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('leaves out a colleague who answers all, and the application does not move', async () => {
    const before = (await record()).application
    google.thread.push({ id: 'colleague-1', from: 'DP <dp@example.com>', text: 'Leo, recusa esse.' })
    await h.recruiting.readReplies()
    expect(await inbound()).not.toContain('Leo, recusa esse.')
    expect(answeredTo('Leo, recusa esse.')).toBe(false)
    const after = (await record()).application
    expect([after.status, after.stage]).toEqual([before.status, before.stage])
  })

  it('records another address with no AI answer and warns who runs the opening', async () => {
    google.thread.push({
      id: 'elsewhere-1',
      from: 'Leo <leo.reis@other.example.net>',
      text: 'Sou eu, de outro e-mail. <https://example.net|Abra aqui>',
    })
    await h.recruiting.readReplies()
    expect((await inbound()).some((body) => body.startsWith('Sou eu, de outro e-mail.'))).toBe(true)
    expect(answeredTo('Sou eu, de outro e-mail.')).toBe(false)
    expect(notices.at(-1)?.text).toContain('não é o cadastrado')
    expect(notices.at(-1)?.text).toContain('&lt;https://example.net|Abra aqui&gt;')
  })

  it('records an automatic reply from the candidate with no AI answer', async () => {
    google.thread.push({
      id: 'auto-1',
      from: 'Leo Reis <leo@candidate.example.org>',
      text: 'Estou fora até segunda.',
      headers: [{ name: 'Auto-Submitted', value: 'auto-replied' }],
    })
    await h.recruiting.readReplies()
    expect(await inbound()).toContain('Estou fora até segunda.')
    expect(answeredTo('Estou fora até segunda.')).toBe(false)
  })

  it('does not answer the out-of-office when the conversation is handed back', async () => {
    await h.call(people.peopleTeam, 'POST', `/applications/${leo}/takeover`)
    const calls = h.gateway.calls.length
    await h.call(people.peopleTeam, 'POST', `/applications/${leo}/handback`)
    expect(h.gateway.calls.length).toBe(calls)
  })

  it('answers the registered address as today', async () => {
    google.thread.push({ id: 'reply-1', from: 'Leo Reis <leo@candidate.example.org>', text: 'Posso remoto?' })
    await h.recruiting.readReplies()
    expect(await inbound()).toContain('Posso remoto?')
    expect(answeredTo('Posso remoto?')).toBe(true)
  })

  it('answers on hand back when the last e-mail came from the registered address', async () => {
    await h.call(people.peopleTeam, 'POST', `/applications/${leo}/takeover`)
    google.thread.push({ id: 'reply-2', from: 'Leo Reis <leo@candidate.example.org>', text: 'Alguém aí?' })
    await h.recruiting.readReplies()
    expect(answeredTo('Alguém aí?')).toBe(false)
    await h.call(people.peopleTeam, 'POST', `/applications/${leo}/handback`)
    expect(answeredTo('Alguém aí?')).toBe(true)
  })
})
