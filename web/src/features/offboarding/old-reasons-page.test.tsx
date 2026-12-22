import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { OldReasons } from '../../../../src/offboarding/old-reasons-model.js'
import { OldReasonsView } from './old-reasons-page.js'

const options = [{ id: 'new', decidedBy: 'person', name: 'Outra oportunidade', archived: false }] as const
const data: OldReasons = {
  options: [...options],
  pending: [
    { key: 'a', decidedBy: 'person', name: 'Nova proposta', suggestedId: 'new' },
    { key: 'b', decidedBy: 'person', name: 'Não informado', suggestedId: null },
  ],
  merged: [
    {
      key: 'c',
      decidedBy: 'person',
      name: 'Outro emprego',
      reasonName: 'Outra oportunidade',
      byName: 'Helena',
      at: '2027-01-12T12:00:00Z',
    },
  ],
}

const render = (view: OldReasons) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <OldReasonsView data={view} actions={{ merge: () => undefined, undo: () => undefined }} />
    </MemoryRouter>,
  )

describe('the old reasons', () => {
  it('approves the suggestions with one button and leaves the unsure ones out of it', () => {
    const html = render(data)
    expect(html).toContain('Juntar a sugestão')
    expect(html).toContain('Sem sugestão, escolha o motivo')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Juntar Não informado"/)
    expect(html).toContain('Conta em Outra oportunidade. Por Helena em 12/01')
    expect(html).toContain('aria-label="Desfazer a junção de Outro emprego"')
  })

  it('says when there is nothing to join', () => {
    const html = render({ options: [...options], pending: [], merged: [] })
    expect(html).toContain('Nenhum motivo antigo para juntar')
    expect(html).not.toContain('Juntar a sugestão')
  })
})
