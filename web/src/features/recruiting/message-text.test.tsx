import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { groupMessages } from './conversation-panel.js'
import { splitSteps } from './inbox-page.js'
import { linkParts, MessageText, messageBlocks, registrableDomain } from './message-text.js'

const origin = 'https://colmeia.example'

describe('message text', () => {
  it('keeps line breaks and turns dash and numbered lines into lists', () => {
    expect(messageBlocks('Oi!\nMande estes:\n\n- RG\n- CPF\n\n1. Primeiro\n2) Segundo\n\nObrigada.')).toEqual(
      [
        { kind: 'paragraph', lines: ['Oi!', 'Mande estes:'] },
        { kind: 'bullets', items: ['RG', 'CPF'] },
        { kind: 'numbers', items: ['Primeiro', 'Segundo'] },
        { kind: 'paragraph', lines: ['Obrigada.'] },
      ],
    )
  })

  it('names the admission link and shows the domain of any other link', () => {
    const parts = linkParts(
      `Pelo link: ${origin}/public/admission/abc.token. Ou veja https://www.exemplo.com.br/a?b=1, e pronto`,
      origin,
    )
    expect(parts).toEqual([
      { kind: 'text', value: 'Pelo link: ' },
      { kind: 'link', href: `${origin}/public/admission/abc.token`, label: 'Link para enviar os documentos' },
      { kind: 'text', value: '. Ou veja ' },
      { kind: 'link', href: 'https://www.exemplo.com.br/a?b=1', label: 'exemplo.com.br' },
      { kind: 'text', value: ', e pronto' },
    ])
  })

  it('does not trust a lookalike host with the friendly name', () => {
    const [, link] = linkParts('Veja https://colmeia.example.evil.test/public/admission/x', origin)
    expect(link).toEqual({
      kind: 'link',
      href: 'https://colmeia.example.evil.test/public/admission/x',
      label: 'evil.test',
    })
  })

  it('renders markup in the message as text, never as HTML', () => {
    const html = renderToStaticMarkup(<MessageText value={'<b>oi</b> <img src=x onerror=alert(1)>'} />)
    expect(html).toContain('&lt;b&gt;oi&lt;/b&gt;')
    expect(html).not.toContain('<img')
  })

  it('opens links in a new tab without handing over the page', () => {
    const html = renderToStaticMarkup(<MessageText value="Veja https://exemplo.com.br/a" />)
    expect(html).toContain('target="_blank" rel="noopener noreferrer"')
    expect(html).toContain('exemplo.com.br')
    expect(html).not.toContain('javascript:')
  })
})

describe('conversation grouping', () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 18, 12, minutes)).toISOString()
  const message = (id: string, from: 'agent' | 'candidate' | 'person', minutes: number) => ({
    id,
    channel: 'whatsapp' as const,
    from,
    onBehalfOf: from === 'candidate' ? null : 'Joana Ribeiro',
    text: id,
    at: at(minutes),
  })

  it('names the author once for messages in a row from the same voice', () => {
    const groups = groupMessages(
      [
        message('a', 'agent', 0),
        message('b', 'agent', 1),
        message('c', 'candidate', 2),
        message('d', 'agent', 50),
      ],
      'Lívia Azevedo',
    )
    expect(groups.map((group) => [group.author, group.items.map((item) => item.id)])).toEqual([
      ['IA, em nome de Joana', ['a', 'b']],
      ['Lívia', ['c']],
      ['IA, em nome de Joana', ['d']],
    ])
  })
})

describe('admission steps', () => {
  it('sets skipped steps apart from the ones that still count', () => {
    const { main, skipped } = splitSteps([
      { key: 'a', status: 'done' },
      { key: 'b', status: 'skipped' },
      { key: 'c', status: 'waiting' },
    ])
    expect(main.map((step) => step.key)).toEqual(['a', 'c'])
    expect(skipped.map((step) => step.key)).toEqual(['b'])
  })
})

describe('foreign link names', () => {
  it('names a foreign link by its registrable domain, so our host as a subdomain does not read as ours', () => {
    expect(registrableDomain('colmeia.example.com.br.evil.com')).toBe('evil.com')
    expect(registrableDomain('www.exemplo.com.br')).toBe('exemplo.com.br')
    expect(registrableDomain('docs.example.co.uk')).toBe('example.co.uk')
    expect(registrableDomain('example.org')).toBe('example.org')
  })
})
