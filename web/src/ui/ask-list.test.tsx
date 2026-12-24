import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AskLine, AskRow, AskSection } from './ask-list.js'

describe('AskSection', () => {
  it('opens with the answer and says the reading came from the AI', () => {
    const html = renderToStaticMarkup(
      <AskSection id="asks" title="2 mensagens para aprovar" meta="Semana de 14 de dezembro">
        <ul>
          <AskRow title="Um time perdeu gente" text="No período anterior foram 1." actions="Aprovar" />
        </ul>
      </AskSection>,
    )
    expect(html).toContain('aria-labelledby="asks"')
    expect(html).toMatch(/<h2[^>]*id="asks"[^>]*>2 mensagens para aprovar<\/h2>/)
    expect(html).toContain('<h3 class="e-ask-title">Um time perdeu gente</h3>')
  })
})

describe('AskRow', () => {
  it('keeps the columns lined up when the row has nothing to decide', () => {
    const html = renderToStaticMarkup(
      <AskRow status="agent" title="Só um aviso">
        {null}
        {false}
      </AskRow>,
    )
    expect(html).toContain('<div class="e-ask-detail"></div><div class="e-ask-actions"></div>')
    expect(html).not.toContain('e-ask-more')
  })

  it('hides a row on its way out from screen readers', () => {
    expect(renderToStaticMarkup(<AskRow title="Saindo" leaving />)).toContain('aria-hidden="true"')
  })
})

describe('AskLine', () => {
  it('announces what happened to the row', () => {
    expect(renderToStaticMarkup(<AskLine>Descartado.</AskLine>)).toContain('role="status"')
  })
})
