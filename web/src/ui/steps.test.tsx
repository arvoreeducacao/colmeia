import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Steps, stepStateOf } from './steps.js'

const steps = [
  { key: 'who', title: 'Para quem', decision: 'Todo o time de Vendas, 42 pessoas' },
  { key: 'what', title: 'O que perguntar', content: <p>perguntas</p> },
  { key: 'when', title: 'Quando' },
  { key: 'review', title: 'Revisar' },
]

describe('Steps', () => {
  it('tells done, current and next apart', () => {
    expect([0, 1, 2].map((index) => stepStateOf(index, 1))).toEqual(['done', 'current', 'next'])
  })

  it('shows the decision of a done step in one line and opens only the current one', () => {
    const html = renderToStaticMarkup(<Steps steps={steps} current={1} label="Criar pesquisa" />)
    expect(html).toContain('<ol class="e-steps" aria-label="Criar pesquisa">')
    expect(html).toContain('<p class="e-step-decision">Todo o time de Vendas, 42 pessoas</p>')
    expect(html).toMatch(
      /<li class="e-step is-current" aria-current="step">[\s\S]*?<div class="e-step-content"><p>perguntas<\/p><\/div>/,
    )
    expect(html).toContain('<li class="e-step is-next">')
    expect(html).toContain('Para quem<span class="e-visually-hidden">, feito</span>')
    expect(html).toContain('Quando<span class="e-visually-hidden">, depois</span>')
    expect(html).not.toContain('e-step-edit')
  })

  it('offers to change a done step when the screen allows it', () => {
    const html = renderToStaticMarkup(<Steps steps={steps} current={2} onEdit={() => {}} />)
    expect(html.match(/class="e-step-edit"/g)).toHaveLength(2)
    expect(html).toContain('Mudar<span class="e-visually-hidden"> Para quem</span>')
  })
})
