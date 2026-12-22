import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { openOwnAsks } from './api.js'
import { OwnAsksSwitch } from './reasons-page.js'

const show = (ownAsks: boolean, canChange = true) =>
  renderToStaticMarkup(<OwnAsksSwitch settings={{ ownAsks, canChange }} change={async () => undefined} />)

describe('the switch of the request made by the person', () => {
  it('says how it is, and offers the change only to the people team', () => {
    expect(show(false)).toContain('só a liderança e o time de Gente registram saídas')
    expect(show(false)).toContain('Ligar para todos')
    expect(show(true)).toContain('Ligado para todas as pessoas')
    expect(show(true)).toContain('Desligar')
    expect(show(false, false)).not.toContain('<button')
  })

  it('sends the choice', async () => {
    const fetcher = vi.fn(async () => Response.json({ ownAsks: true, canChange: true }))
    await openOwnAsks(true, fetcher as unknown as typeof fetch)
    expect(fetcher).toHaveBeenCalledWith(
      '/api/offboarding/settings',
      expect.objectContaining({ method: 'PUT', body: '{"ownAsks":true}' }),
    )
  })
})
