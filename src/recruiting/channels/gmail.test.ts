import { describe, expect, it } from 'vitest'
import { addressOf, createGmail, GmailAuthError, isAutomatic, mimeMessage, replyText } from './gmail.js'

const config = {
  clientId: 'id',
  clientSecret: 'secret',
  refreshToken: 'refresh',
  mailbox: 'vagas@example.com',
}

describe('gmail channel', () => {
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

  it('sends in a thread and reads the messages of that thread', async () => {
    const calls: { url: string; body?: string }[] = []
    const encoded = Buffer.from('Topo a faixa.\n> antigo').toString('base64url')
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: init.body ? String(init.body) : undefined })
      const json = url.includes('oauth2')
        ? { access_token: 'access', expires_in: 3600 }
        : url.includes('/messages/send')
          ? { id: 'sent-1', threadId: 'thread-1' }
          : url.includes('/threads/thread-1?format=full')
            ? {
                messages: [
                  {
                    id: 'in-1',
                    payload: {
                      headers: [{ name: 'From', value: 'Camila <camila@example.com>' }],
                      mimeType: 'multipart/alternative',
                      parts: [{ mimeType: 'text/plain', body: { data: encoded } }],
                    },
                  },
                ],
              }
            : {}
      return new Response(JSON.stringify(json), { status: 200 })
    }) as unknown as typeof fetch
    const gmail = createGmail(config, fetcher)
    expect(
      await gmail.send(
        { channel: 'email', to: 'camila@example.com', subject: 'Vaga', body: 'Oi' },
        'thread-1',
      ),
    ).toEqual({ id: 'sent-1', threadId: 'thread-1' })
    expect(JSON.parse(calls[1]?.body ?? '{}').threadId).toBe('thread-1')
    expect(await gmail.thread('thread-1')).toEqual([
      {
        id: 'in-1',
        from: 'camila@example.com',
        text: 'Topo a faixa.',
        sentAt: null,
        subject: null,
        messageId: null,
        automatic: false,
      },
    ])
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1)
  })

  it('tells when the person took the consent back', async () => {
    const fetcher = (async () =>
      new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })) as unknown as typeof fetch
    await expect(createGmail(config, fetcher).thread('thread-1')).rejects.toBeInstanceOf(GmailAuthError)
  })

  it('tells an automatic reply from a person writing', () => {
    const h = (name: string, value: string) => [{ name, value }]
    expect(isAutomatic(h('Auto-Submitted', 'auto-replied'), 'caio@example.com')).toBe(true)
    expect(isAutomatic(h('Auto-Submitted', 'no'), 'caio@example.com')).toBe(false)
    expect(isAutomatic(h('X-Autoreply', 'yes'), 'caio@example.com')).toBe(true)
    expect(isAutomatic(h('Precedence', 'auto_reply'), 'caio@example.com')).toBe(true)
    expect(
      isAutomatic(h('Content-Type', 'multipart/report; report-type=delivery-status'), 'x@example.com'),
    ).toBe(true)
    expect(isAutomatic([], 'mailer-daemon@googlemail.com')).toBe(true)
    expect(isAutomatic([], 'caio@example.com')).toBe(false)
    expect(isAutomatic(h('X-Auto-Response-Suppress', 'All'), 'caio@example.com')).toBe(false)
  })
})
