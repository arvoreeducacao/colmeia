import { describe, expect, it } from 'vitest'
import { addressOf, createGmail, loadGmailConfig, mimeMessage, replyText } from './gmail.js'

const config = {
  clientId: 'id',
  clientSecret: 'secret',
  refreshToken: 'refresh',
  mailbox: 'vagas@example.com',
}

describe('gmail channel', () => {
  it('turns on only with the mailbox and its token', () => {
    expect(loadGmailConfig({ RECRUITING_MAILBOX: 'vagas@example.com' })).toBeUndefined()
  })

  it('writes a UTF-8 message with an encoded subject', () => {
    const mime = mimeMessage('vagas@example.com', {
      channel: 'email',
      to: 'camila@example.com',
      subject: 'SDR Júnior',
      body: 'Olá, Camila!',
    })
    expect(mime).toContain('Subject: =?UTF-8?B?')
    const body = mime.split('\r\n\r\n')[1] ?? ''
    expect(Buffer.from(body, 'base64').toString('utf8')).toBe('Olá, Camila!')
  })

  it('keeps only the new part of a reply and the bare address of the sender', () => {
    expect(replyText('Topo a faixa.\n\nEm seg., 14 de dez. de 2026, Vagas escreveu:\n> Oi')).toBe(
      'Topo a faixa.',
    )
    expect(replyText('Sim\r\n> antigo')).toBe('Sim')
    expect(addressOf('Camila Souza <Camila@Example.com>')).toBe('camila@example.com')
  })

  it('sends from the mailbox and reads unread replies', async () => {
    const calls: { url: string; body?: string }[] = []
    const encoded = Buffer.from('Topo a faixa.\n> antigo').toString('base64url')
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: init.body ? String(init.body) : undefined })
      const json = url.includes('oauth2')
        ? { access_token: 'access', expires_in: 3600 }
        : url.includes('/messages/send')
          ? { id: 'sent-1' }
          : url.includes('/messages?q=')
            ? { messages: [{ id: 'in-1' }] }
            : url.includes('/messages/in-1?format=full')
              ? {
                  payload: {
                    headers: [{ name: 'From', value: 'Camila <camila@example.com>' }],
                    mimeType: 'multipart/alternative',
                    parts: [{ mimeType: 'text/plain', body: { data: encoded } }],
                  },
                }
              : {}
      return new Response(JSON.stringify(json), { status: 200 })
    }) as unknown as typeof fetch
    const gmail = createGmail(config, fetcher)
    expect(
      await gmail.messenger.send({ channel: 'email', to: 'camila@example.com', subject: 'Vaga', body: 'Oi' }),
    ).toEqual({ externalId: 'sent-1' })
    expect(await gmail.unread()).toEqual([{ id: 'in-1', from: 'camila@example.com', text: 'Topo a faixa.' }])
    await gmail.markRead('in-1')
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1)
    expect(calls.at(-1)).toMatchObject({ body: JSON.stringify({ removeLabelIds: ['UNREAD'] }) })
  })
})
