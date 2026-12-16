import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Composer } from './composer.js'

const noop = () => {}

describe('Composer', () => {
  it('labels the text area and keeps the send button off until there is enough text', () => {
    const html = renderToStaticMarkup(
      <Composer
        value="oi"
        onChange={noop}
        onSubmit={noop}
        label="O que você quer?"
        sendLabel="Enviar"
        minLength={3}
      />,
    )
    expect(html).toMatch(
      /<label for="([^"]+)" class="e-visually-hidden">O que você quer\?<\/label><textarea[^>]*id="\1"/,
    )
    expect(html).toContain('para enviar')
    expect(html).toMatch(/<button type="submit" class="e-composer-send" aria-label="Enviar" disabled="">/)
  })

  it('turns the send button on once the text is long enough', () => {
    const html = renderToStaticMarkup(
      <Composer
        value="olá"
        onChange={noop}
        onSubmit={noop}
        label="Pedido"
        sendLabel="Enviar"
        minLength={3}
      />,
    )
    expect(html).toMatch(/<button type="submit" class="e-composer-send" aria-label="Enviar">/)
  })

  it('locks the text and drops the send row once sent', () => {
    const html = renderToStaticMarkup(
      <Composer
        value="Mais um SDR"
        onChange={noop}
        onSubmit={noop}
        label="Pedido"
        sendLabel="Enviar"
        locked
      />,
    )
    expect(html).toContain('class="e-composer is-locked"')
    expect(html).toContain('readOnly=""')
    expect(html).not.toContain('e-composer-send')
  })

  it('takes its own hint and length limit', () => {
    const html = renderToStaticMarkup(
      <Composer
        value=""
        onChange={noop}
        onSubmit={noop}
        label="Pedido"
        sendLabel="Enviar"
        hint="para mandar à IA"
        maxLength={500}
      />,
    )
    expect(html).toContain('para mandar à IA')
    expect(html).toContain('maxLength="500"')
  })
})
