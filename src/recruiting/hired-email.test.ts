import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { createTokenCipher } from './channels/token-cipher.js'
import type { HiredMessage } from './conversation.js'
import { GMAIL_READ, GMAIL_SEND } from './mailboxes.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

const idToken = (email: string) =>
  ['header', Buffer.from(JSON.stringify({ email, email_verified: true })).toString('base64url'), 'sig'].join(
    '.',
  )

const text = (value: string) => Buffer.from(value).toString('base64url')
const hoursAgo = (hours: number) => String(Date.now() - hours * 3_600_000)

function googleFake() {
  const calls: string[] = []
  const sent: string[] = []
  const thread = {
    messages: [
      {
        id: 'admission-1',
        internalDate: hoursAgo(30),
        payload: {
          headers: [
            { name: 'From', value: 'Otavio <otavio@example.com>' },
            { name: 'Subject', value: 'Documentos da sua admissão' },
          ],
          mimeType: 'text/plain',
          body: { data: text('Oi, Caio! Mande os documentos pelo link.') },
        },
      },
      {
        id: 'reply-1',
        internalDate: hoursAgo(1),
        payload: {
          headers: [
            { name: 'From', value: 'Caio Nunes <caio@example.com>' },
            { name: 'Message-ID', value: '<reply-1@example.com>' },
          ],
          mimeType: 'text/plain',
          body: { data: text('Mandei o RG.\n\nEm seg., Otavio escreveu:\n> Oi, Caio!') },
        },
      },
      {
        id: 'auto-1',
        internalDate: hoursAgo(1),
        payload: {
          headers: [
            { name: 'From', value: 'Caio Nunes <caio@example.com>' },
            { name: 'Auto-Submitted', value: 'auto-replied' },
          ],
          mimeType: 'text/plain',
          body: { data: text('Estou fora até segunda.') },
        },
      },
      {
        id: 'colleague-1',
        internalDate: hoursAgo(1),
        payload: {
          headers: [{ name: 'From', value: 'DP <dp@example.com>' }],
          mimeType: 'text/plain',
          body: { data: text('Caio, o exame é na quinta.') },
        },
      },
      {
        id: 'elsewhere-1',
        internalDate: hoursAgo(1),
        payload: {
          headers: [{ name: 'From', value: 'Caio <caio.nunes@other.example.org>' }],
          mimeType: 'text/plain',
          body: { data: text('Respondo daqui também.') },
        },
      },
      {
        id: 'by-hand-1',
        internalDate: hoursAgo(2),
        payload: {
          headers: [{ name: 'From', value: 'Otavio <otavio@example.com>' }],
          mimeType: 'text/plain',
          body: { data: text('Caio, te ligo amanhã.') },
        },
      },
    ],
  }
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push(url)
    if (url.includes('/messages/send')) sent.push(String(init.body))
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
            ? { id: `sent-${calls.length}`, threadId: 'thread-candidate' }
            : url.includes('/threads/thread-hire')
              ? thread
              : { messages: [] }
    return new Response(JSON.stringify(json), { status: 200 })
  }) as unknown as typeof fetch
  return { calls, sent, fetcher }
}

describe.skipIf(!testDatabaseUrl)('replies by e-mail from a hire in admission', () => {
  let h: Harness
  let caio: string
  let open = true
  const handed: { applicationId: string; message: HiredMessage }[] = []
  const google = googleFake()

  const read = async () => {
    handed.length = 0
    return h.recruiting.readReplies()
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
    await h.apply(opening.slug, candidate('Caio Nunes', 'caio@example.com', { phone: null }))
    caio = await h.applicationIdOf('caio@example.com')
    await h.recruiting.store.updateApplication(caio, { status: 'hired' })
    await h.recruiting.store.addMessage({
      applicationId: caio,
      channel: 'email',
      direction: 'outbound',
      body: 'Oi, Caio! Mande os documentos pelo link.',
      externalId: `gmail:${people.manager}:thread-hire:admission-1`,
      sentBy: null,
    })
    h.recruiting.conversation.onHiredMessage(async (applicationId, message) => {
      handed.push({ applicationId, message })
      if (message.sameDomain && message.from !== 'caio@example.com') return
      await h.recruiting.hires.receive(applicationId, message)
    })
    h.recruiting.conversation.onHiredOpen(async () => open)
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('leaves the thread alone once the admission is closed', async () => {
    open = false
    google.calls.length = 0
    expect(await read()).toBe(0)
    expect(handed).toEqual([])
    expect(google.calls.filter((url) => url.includes('/threads/thread-hire'))).toEqual([])
    open = true
  })

  it('hands the new part of each reply to the admission, by e-mail, marking automatic replies', async () => {
    expect(await read()).toBe(4)
    expect(
      handed.map(({ applicationId, message }) => [
        applicationId,
        message.channel,
        message.body,
        message.automatic,
        message.from,
        message.sameDomain,
      ]),
    ).toEqual([
      [caio, 'email', 'Mandei o RG.', false, 'caio@example.com', true],
      [caio, 'email', 'Estou fora até segunda.', true, 'caio@example.com', true],
      [caio, 'email', 'Caio, o exame é na quinta.', false, 'dp@example.com', true],
      [caio, 'email', 'Respondo daqui também.', false, 'caio.nunes@other.example.org', false],
    ])
    expect(handed[0]?.message.sentAt).toMatch(/^\d{4}-/)
  })

  it('reads the same message only once', async () => {
    expect(await read()).toBe(1)
    expect(handed.map(({ message }) => message.from)).toEqual(['dp@example.com'])
  })

  it('records what the owner of the mailbox wrote by hand as theirs and leaves the conversation with the AI', async () => {
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${caio}/record`)
    const messages = record.body.messages as {
      channel: string
      direction: string
      sentBy: string | null
      body: string
    }[]
    expect(messages.filter((m) => m.direction === 'inbound').map((m) => [m.channel, m.body])).toEqual([
      ['email', 'Mandei o RG.'],
      ['email', 'Estou fora até segunda.'],
      ['email', 'Respondo daqui também.'],
    ])
    expect(messages.find((m) => m.body === 'Caio, o exame é na quinta.')).toBeUndefined()
    expect(messages.find((m) => m.body === 'Caio, te ligo amanhã.')).toMatchObject({
      channel: 'email',
      direction: 'outbound',
      sentBy: people.manager,
    })
    expect(record.body.application.takenOverBy).toBeNull()
    expect(await h.recruiting.hires.heldBy(caio)).toBeNull()
    expect((await h.recruiting.hires.conversation(caio)).find((line) => line.byPerson)).toMatchObject({
      body: 'Caio, te ligo amanhã.',
      direction: 'outbound',
    })
  })

  it('answers in the same Gmail thread, as a reply to the last message', async () => {
    google.sent.length = 0
    await h.recruiting.hires.reply(caio, 'Recebemos, obrigado!', 'email')
    const body = JSON.parse(google.sent[0] ?? '{}') as { raw: string; threadId?: string }
    const raw = Buffer.from(body.raw, 'base64url').toString()
    expect(body.threadId).toBe('thread-hire')
    expect(raw).toContain('To: caio@example.com')
    expect(raw).toContain(
      `Subject: =?UTF-8?B?${Buffer.from('Re: Documentos da sua admissão').toString('base64')}?=`,
    )
    expect(raw).toContain('In-Reply-To: <reply-1@example.com>')
  })

  it('reads again the facts of one message for the hand back', async () => {
    const id = (message: string) => `gmail:${people.manager}:thread-hire:${message}`
    expect(await h.recruiting.hires.emailFacts?.(id('auto-1'))).toMatchObject({ automatic: true })
    expect(await h.recruiting.hires.emailFacts?.(id('elsewhere-1'))).toMatchObject({
      from: 'caio.nunes@other.example.org',
      automatic: false,
      sameDomain: false,
    })
    expect(await h.recruiting.hires.emailFacts?.(id('missing'))).toBeNull()
  })
})
