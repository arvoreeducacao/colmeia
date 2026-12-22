import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { comparisonSchema } from './comparison-api.js'
import { comparisonExample } from './comparison-example.js'
import { ComparisonTable } from './comparison-section.js'

const render = (data: typeof comparisonExample, leads = false) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ComparisonTable data={comparisonSchema.parse(data)} leads={leads} />
    </MemoryRouter>,
  )

describe('hiring comparison', () => {
  it('puts the interview beside the probation and the last review', () => {
    const html = render(comparisonExample)
    expect(html).toContain('Entrevista técnica: 5 de 6 critérios mostrados')
    expect(html).toContain('Leitura dos 90 dias')
    expect(html).toContain('Desempenho: Supera')
    expect(html).toContain('Uso em escala: Pede ajuda nas consultas pesadas')
    expect(html).toContain('href="/openings/opening-example/applications/app-example"')
    expect(html).toContain('href="/reviews/cycles/cycle-example"')
    expect(render(comparisonExample, true)).toContain('href="/me/team/reviews/cycle-example"')
  })

  it('keeps the interview closed, with no link, for who does not follow the opening', () => {
    const { hiring } = comparisonExample
    if (!hiring) throw new Error('the example has hiring data')
    const html = render({ ...comparisonExample, hiring: { ...hiring, openingId: null, interviews: null } })
    expect(html).toContain('Só quem acompanha a vaga lê a entrevista')
    expect(html).not.toContain('/openings/')
  })

  it('says when there is nothing to compare', () => {
    expect(render({ hiring: null, probation: null, performance: null })).toContain(
      'Ainda não há entrevista, experiência nem avaliação para comparar.',
    )
  })
})
