import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createWhatsAppMessenger,
  inboundMessages,
  loadWhatsAppConfig,
  samePhone,
  signatureIsValid,
  WhatsAppError,
} from './whatsapp.js'

const config = {
  token: 'test-token',
  phoneNumberId: '111',
  appSecret: 'test-secret',
  verifyToken: 'test-verify',
  graphUrl: 'https://graph.example.test/v25.0',
}

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof fetch
  return { calls, fetcher }
}

describe('whatsapp channel', () => {
  it('turns on only with every setting', () => {
    expect(loadWhatsAppConfig({ WHATSAPP_CLOUD_TOKEN: 'x' })).toBeUndefined()
    expect(
      loadWhatsAppConfig({
        WHATSAPP_CLOUD_TOKEN: 't',
        WHATSAPP_CLOUD_PHONE_NUMBER_ID: '1',
        WHATSAPP_CLOUD_APP_SECRET: 's',
        WHATSAPP_CLOUD_VERIFY_TOKEN: 'v',
      })?.graphUrl,
    ).toBe('https://graph.facebook.com/v25.0')
  })

  it('matches Brazilian numbers with or without the ninth digit and the country code', () => {
    expect(samePhone('+55 21 99999-0000', '5521999990000')).toBe(true)
    expect(samePhone('(21) 99999-0000', '552199990000')).toBe(true)
    expect(samePhone('+55 11 99999-0000', '5521999990000')).toBe(false)
    expect(samePhone('9999', '9999')).toBe(false)
  })

  it('accepts only webhooks signed with the app secret', () => {
    const raw = '{"entry":[]}'
    const signature = `sha256=${createHmac('sha256', 'test-secret').update(raw).digest('hex')}`
    expect(signatureIsValid(raw, signature, 'test-secret')).toBe(true)
    expect(signatureIsValid(raw, signature, 'other')).toBe(false)
    expect(signatureIsValid(raw, undefined, 'test-secret')).toBe(false)
    expect(signatureIsValid(`${raw} `, signature, 'test-secret')).toBe(false)
  })

  it('reads text messages sent to this number only', () => {
    const change = (phoneNumberId: string, messages: unknown[]) => ({
      field: 'messages',
      value: { metadata: { phone_number_id: phoneNumberId }, messages },
    })
    const payload = {
      entry: [
        {
          changes: [
            change('111', [
              { id: 'wamid.1', from: '5521999990000', type: 'text', text: { body: ' Topo a faixa ' } },
              { id: 'wamid.2', from: '5521999990000', type: 'image' },
            ]),
            change('222', [
              { id: 'wamid.3', from: '5521999990000', type: 'text', text: { body: 'outro número' } },
            ]),
          ],
        },
      ],
    }
    expect(inboundMessages(payload, '111')).toEqual([
      { id: 'wamid.1', from: '5521999990000', text: 'Topo a faixa', phoneNumberId: '111' },
    ])
  })

  it('sends text inside the window and the approved template outside it', async () => {
    const { calls, fetcher } = fakeFetch(200, { messages: [{ id: 'wamid.out' }] })
    const messenger = createWhatsAppMessenger(config, fetcher)
    expect(await messenger.send({ channel: 'whatsapp', to: '+55 21 99999-0000', body: 'Oi' })).toEqual({
      externalId: 'wamid.out',
    })
    await messenger.send({
      channel: 'whatsapp',
      to: '+55 21 99999-0000',
      body: 'Oi, Camila!',
      template: { name: 'recruiting_first_contact', language: 'pt_BR', params: ['Camila', 'SDR'] },
    })
    expect(calls[0]?.url).toBe('https://graph.example.test/v25.0/111/messages')
    const headers = calls[0]?.init.headers as Record<string, string> | undefined
    expect(headers?.authorization).toBe('Bearer test-token')
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      messaging_product: 'whatsapp',
      to: '5521999990000',
      type: 'text',
      text: { body: 'Oi' },
    })
    expect(JSON.parse(String(calls[1]?.init.body)).template).toEqual({
      name: 'recruiting_first_contact',
      language: { code: 'pt_BR' },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: 'Camila' },
            { type: 'text', text: 'SDR' },
          ],
        },
      ],
    })
  })

  it('fails with the provider status when the send is refused', async () => {
    const { fetcher } = fakeFetch(400, { error: { code: 131047 } })
    const messenger = createWhatsAppMessenger(config, fetcher)
    await expect(
      messenger.send({ channel: 'whatsapp', to: '5521999990000', body: 'Oi' }),
    ).rejects.toBeInstanceOf(WhatsAppError)
  })
})
