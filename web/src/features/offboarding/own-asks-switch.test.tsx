import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { changeExitSettings } from './api.js'
import { LeadersReadSwitch, OwnAsksSwitch } from './reasons-page.js'

const show = (ownAsks: boolean, canChange = true) =>
  renderToStaticMarkup(
    <OwnAsksSwitch
      settings={{ ownAsks, leadersReadReason: false, canChange }}
      change={async () => undefined}
    />,
  )

describe('the switch of the request made by the person', () => {
  it('says how it is, and offers the change only to the people team', () => {
    expect(show(false)).toContain('só a liderança e o time de Gente registram saídas')
    expect(show(false)).toContain('Ligar para todos')
    expect(show(true)).toContain('Ligado para todas as pessoas')
    expect(show(true)).toContain('Desligar')
    expect(show(false, false)).not.toContain('<button')
  })

  it('sends the choice', async () => {
    const fetcher = vi.fn(async () => Response.json({}))
    await changeExitSettings({ ownAsks: true }, fetcher as unknown as typeof fetch)
    expect(fetcher).toHaveBeenCalledWith(
      '/api/offboarding/settings',
      expect.objectContaining({ method: 'PUT', body: '{"ownAsks":true}' }),
    )
  })
})

describe('the choice of what leaders see of the talk', () => {
  const choice = (leadersReadReason: boolean, canChange = true) =>
    renderToStaticMarkup(
      <LeadersReadSwitch
        settings={{ ownAsks: false, leadersReadReason, canChange }}
        change={async () => undefined}
      />,
    )

  it('says what leaders see now and offers the other choice to the people team', () => {
    expect(choice(false)).toContain('Só que a conversa aconteceu')
    expect(choice(false)).toContain('Mostrar também o motivo')
    expect(choice(true)).toContain('Que a conversa aconteceu e o motivo principal')
    expect(choice(true)).toContain('Mostrar só que aconteceu')
    expect(choice(false, false)).not.toContain('<button')
  })
})
