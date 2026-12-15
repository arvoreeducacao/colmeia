import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Card } from './api.js'
import { avatarColor, CardView } from './cards.js'
import { exampleQuestion, lessonExample } from './example-data.js'
import { HintPanel, hintThread } from './hint-panel.js'
import { plainMode, plainText, RichText, toSpans } from './rich-text.js'

const invoice = exampleQuestion('fake-invoice')
const invoiceCard = invoice?.kind === 'judge' ? invoice.card : null

describe('lesson cards', () => {
  it('reads rich text as spans', () => {
    expect(toSpans(undefined)).toEqual([])
    expect(toSpans('oi')).toEqual([{ text: 'oi' }])
    expect(toSpans(['a ', { text: 'b', clue: 1 }])).toEqual([{ text: 'a ' }, { text: 'b', clue: 1 }])
    expect(plainText(['a ', { text: 'b', clue: 1 }])).toBe('a b')
  })

  it('marks the clues with numbered pins only after the answer', () => {
    const value = ['Pague ', { text: 'hoje', clue: 2 }]
    expect(renderToStaticMarkup(<RichText value={value} mode={plainMode} />)).toBe('Pague hoje')
    const revealed = renderToStaticMarkup(
      <RichText value={value} mode={{ kind: 'revealed', toneOf: () => 'safe' }} />,
    )
    expect(revealed).toContain('<mark class="lr-mark lr-mark-safe">hoje</mark>')
    expect(revealed).toContain(
      '<span class="e-visually-hidden">pista 2</span><span aria-hidden="true">2</span>',
    )
    expect(renderToStaticMarkup(<RichText value={{ text: 'x' }} mode={{ kind: 'hint' }} />)).toBe('<b>x</b>')
  })

  it('turns zones into buttons the person can press', () => {
    const html = renderToStaticMarkup(
      <RichText
        value={['Link ', { text: 'falso', zone: 'url' }, { text: ' outro', zone: 'other' }]}
        mode={{ kind: 'spot', selected: ['url'], onToggle: () => undefined }}
      />,
    )
    expect(html).toContain(
      '<button type="button" class="lr-zone lr-zone-on" aria-pressed="true">falso</button>',
    )
    expect(html).toContain('class="lr-zone" aria-pressed="false"> outro</button>')
  })

  it('draws an e-mail with sender, subject, attachment and where the button leads', () => {
    if (!invoiceCard) throw new Error('missing card')
    const html = renderToStaticMarkup(<CardView card={invoiceCard} mode={plainMode} />)
    expect(html).toContain('<p class="lr-mail-name">Financeiro Empresa</p>')
    expect(html).toContain('financeiro@example-pagamentos.com')
    expect(html).toContain('Boleto vencido: regularize hoje')
    expect(html).toContain(
      '<span class="e-visually-hidden">Anexo: </span><span class="lr-attach-name">boleto_0923.html</span>',
    )
    expect(html).toContain('<span class="e-visually-hidden">O botão leva para: </span>')
    expect(html).not.toContain('pista')
    const revealed = renderToStaticMarkup(
      <CardView card={invoiceCard} mode={{ kind: 'revealed', toneOf: () => 'danger' }} />,
    )
    expect(revealed).toContain('lr-attach lr-attach-danger')
    expect(revealed).toContain('pista 3')
  })

  it('draws a chat and a call', () => {
    const chat: Card = {
      channel: 'whatsapp',
      contactName: 'Número novo',
      notice: 'Este número não está nos seus contatos.',
      messages: [
        { from: 'them', text: 'Oi, preciso de um favor', time: '10:02' },
        { from: 'me', text: 'Quem é?' },
      ],
    }
    const html = renderToStaticMarkup(<CardView card={chat} mode={plainMode} />)
    expect(html).toContain('<p class="lr-mail-address">WhatsApp</p>')
    expect(html).toContain('Este número não está nos seus contatos.')
    expect(html).toContain('<p class="lr-chat-bubble lr-chat-mine">Quem é?</p>')
    expect(html).toContain('<span class="lr-chat-time">10:02</span>')
    const sms = renderToStaticMarkup(
      <CardView card={{ channel: 'sms', contactName: 'Banco', messages: [] }} mode={plainMode} />,
    )
    expect(sms).toContain('<p class="lr-mail-address">SMS</p>')
    const call = renderToStaticMarkup(
      <CardView
        card={{
          channel: 'call',
          callerName: 'Suporte',
          callerNumber: '0800 000 0000',
          lines: ['Preciso do código.'],
        }}
        mode={plainMode}
      />,
    )
    expect(call).toContain('<span class="e-visually-hidden">Ligação recebida: </span>Suporte')
    expect(call).toContain('<p class="lr-call-said">O que a pessoa disse</p>')
    expect(avatarColor('Ana')).toBe(avatarColor('Ana'))
  })

  it('opens the hint as a short conversation with follow-up questions', () => {
    if (!invoice) throw new Error('missing question')
    expect(hintThread(invoice).map((bubble) => bubble.from)).toEqual(['you', 'helper', 'helper'])
    const closed = renderToStaticMarkup(
      <HintPanel question={invoice} framing="scam" contacts={lessonExample.contacts} />,
    )
    expect(closed).toContain('aria-expanded="false"')
    expect(closed).toContain('Pedir uma dica')
    expect(closed).not.toContain('Como eu sei se esse boleto é de verdade?')
    const open = renderToStaticMarkup(
      <HintPanel question={invoice} framing="scam" contacts={lessonExample.contacts} initialOpen />,
    )
    expect(open).toContain('aria-expanded="true"')
    expect(open).toContain('Fechar a dica')
    expect(open).toContain(
      '<span class="e-visually-hidden">Você perguntou: </span>Como eu sei se esse boleto é de verdade?',
    )
    expect(open).toContain('<b>@example.com</b>')
    expect(open).toContain('>E se eu já tivesse clicado?</button>')
  })
})
