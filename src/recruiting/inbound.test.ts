import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import type { InboundEmail } from './channels/gmail.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

const whatsapp = {
  token: 'test-token',
  phoneNumberId: '111',
  appSecret: 'test-secret',
  verifyToken: 'test-verify',
  graphUrl: 'https://graph.example.test/v25.0',
}

const webhookBody = (id: string, from: string, text: string, phoneNumberId = '111') =>
  JSON.stringify({
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: phoneNumberId },
              messages: [{ id, from, type: 'text', text: { body: text } }],
            },
          },
        ],
      },
    ],
  })

describe.skipIf(!testDatabaseUrl)('candidate replies arriving from the real channels', () => {
  let h: Harness
  const inbox: InboundEmail[] = []
  const read: string[] = []
  const ids: Record<string, string> = {}

  const post = (body: string, secret = 'test-secret') =>
    h.app.request('/public/recruiting/whatsapp/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
      },
      body,
    })

  beforeAll(async () => {
    h = await createHarness(
      {},
      {
        whatsapp,
        inbox: {
          async unread() {
            return inbox.splice(0)
          },
          async markRead(id) {
            read.push(id)
          },
        },
      },
    )
    const opening = await h.openOpening()
    for (const [key, body] of Object.entries({
      camila: candidate('Camila Souza', 'camila@example.com'),
      leo: candidate('Leo Reis', 'leo@example.com', { phone: null }),
    })) {
      await h.apply(opening.slug, body)
      ids[key] = await h.applicationIdOf(body.email)
    }
    await h.recruiting.screening.screenPending()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('opens a WhatsApp conversation with the approved template, since the candidate never wrote', () => {
    const first = h.messenger.sent.find((m) => m.channel === 'whatsapp')
    expect(first?.template).toEqual({
      name: 'recruiting_first_contact',
      language: 'pt_BR',
      params: ['Camila', 'SDR Júnior'],
    })
    expect(first?.body).toContain('Oi, Camila! Aqui é do recrutamento da Árvore')
    expect(h.messenger.sent.find((m) => m.channel === 'email')?.template).toBeUndefined()
  })

  it('answers the verification of the webhook only with the right token', async () => {
    const ok = await h.app.request(
      '/public/recruiting/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=42',
    )
    expect(await ok.text()).toBe('42')
    expect(
      (
        await h.app.request(
          '/public/recruiting/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42',
        )
      ).status,
    ).toBe(403)
  })

  it('takes a signed reply, finds the candidate by phone and lets the agent answer in free text', async () => {
    expect((await post(webhookBody('wamid.1', '5521999990000', 'Topo a faixa'), 'wrong')).status).toBe(403)
    const before = h.messenger.sent.length
    const response = await post(webhookBody('wamid.1', '552199990000', 'Topo a faixa'))
    expect(await response.json()).toEqual({ received: 1 })
    const reply = h.messenger.sent.slice(before)
    expect(reply.map((m) => [m.channel, m.template])).toEqual([
      ['whatsapp', undefined],
      ['whatsapp', undefined],
    ])
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${ids.camila}/record`)
    expect(record.body.messages.find((m: { body: string }) => m.body === 'Topo a faixa')).toMatchObject({
      direction: 'inbound',
      externalId: 'wamid.1',
    })
    expect(record.body.application.stage).toBe('people_interview')
    const again = h.messenger.sent.length
    await post(webhookBody('wamid.1', '552199990000', 'Topo a faixa'))
    await post(webhookBody('wamid.9', '5511988887777', 'Quem é?'))
    await post(webhookBody('wamid.10', '552199990000', 'Outro número da empresa', '222'))
    expect(h.messenger.sent.length).toBe(again)
  })

  it('reads e-mail replies from the inbox and routes them to the candidate by address', async () => {
    inbox.push(
      { id: 'mail-1', from: 'leo@example.com', text: 'Só posso remoto.' },
      { id: 'mail-2', from: 'stranger@example.com', text: 'Oi' },
    )
    expect(await h.recruiting.readInbox()).toBe(1)
    expect(read).toEqual(['mail-1', 'mail-2'])
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${ids.leo}/record`)
    expect(record.body.application).toMatchObject({ status: 'rejected', rejectedStage: 'conversation' })
  })
})
