import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ExitCounts, ExitNumbers } from '../../../../src/offboarding/numbers-model.js'
import { ExitNumbersView, rangeText, talksDetail } from './numbers-page.js'

const counts = (patch: Partial<ExitCounts> = {}): ExitCounts => ({
  exits: 34,
  previous: 21,
  decided: { person: 23, company: 11, unknown: 0 },
  talks: { recorded: 9, leftOut: 1, total: 12 },
  reasons: [
    { of: 'person', cut: { rows: [{ name: 'Crescimento na carreira', count: 9 }], rest: 12, unnamed: 2 } },
    { of: 'company', cut: { rows: [{ name: 'Desempenho', count: 11 }], rest: 0, unnamed: 0 } },
  ],
  ...patch,
})

const numbers = (patch: Partial<ExitNumbers> = {}): ExitNumbers => ({
  minimum: 5,
  period: '2027',
  years: ['2027', '2026'],
  from: '2027-01-01',
  to: '2027-10-12',
  company: counts(),
  areas: [
    { id: 'sales', name: 'Vendas', exits: 14, previous: null },
    { id: 'tech', name: 'Tecnologia', exits: 9, previous: 6 },
  ],
  otherAreas: 11,
  ...patch,
})

const render = (data: ExitNumbers) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ExitNumbersView data={data} onPeriod={() => undefined} />
    </MemoryRouter>,
  )

describe('the numbers of the exits', () => {
  it('shows the totals, the areas and the reasons, with the small groups added up', () => {
    const html = render(numbers())
    expect(html).toContain('21 em 2026, o ano inteiro')
    expect(html).toContain('68% das saídas')
    expect(html).toContain('9 de 12')
    expect(html).toContain('2 sem registro · 1 não aconteceu')
    expect(html).toContain('oculto')
    expect(html).toContain('Outras áreas')
    expect(html).toContain('Crescimento na carreira')
    expect(html).toContain('Outros motivos')
    expect(html).toContain('2 sem motivo registrado.')
  })

  it('says when no area or reason is large enough', () => {
    const scattered = counts({ reasons: [{ of: 'person', cut: { rows: [], rest: 14, unnamed: 0 } }] })
    const html = render(numbers({ company: scattered, areas: [], otherAreas: 0 }))
    expect(html).toContain('Nenhuma área aparece com 5 saídas ou mais neste ano.')
    expect(html).toContain('Nenhum motivo aparece com 5 saídas ou mais.')
    expect(html).not.toContain('Outros motivos')
  })

  it('shows only the total below five exits, and says when nobody left', () => {
    const few = counts({ exits: 3, decided: null, reasons: [] })
    const html = render(numbers({ company: few, areas: [], otherAreas: 3 }))
    expect(html).toContain('Área e motivo aparecem a partir de 5 saídas no ano.')
    expect(html).not.toContain('Outras áreas')
    const none = counts({ exits: 0, previous: 0, decided: null, reasons: [] })
    expect(render(numbers({ company: none, areas: [], otherAreas: 0 }))).toContain('Ninguém saiu neste ano')
  })

  it('tells a side without exits from a side with few', () => {
    const only = (company: number) =>
      render(
        numbers({
          company: counts({
            decided: { person: 23, company, unknown: 0 },
            reasons: [{ of: 'company', cut: null }],
          }),
        }),
      )
    expect(only(0)).toContain('Nenhuma saída.')
    expect(only(3)).toContain('Menos de 5 saídas.')
  })

  it('writes the period and where the talks stand', () => {
    expect(rangeText(numbers())).toBe('De 1 de janeiro de 2027 a 12 de outubro de 2027')
    expect(talksDetail({ recorded: 0, leftOut: 0, total: 0 })).toBe('Ninguém com o registro no ano')
    expect(talksDetail({ recorded: 4, leftOut: 0, total: 4 })).toBe('Todas registradas')
    expect(talksDetail({ recorded: 1, leftOut: 2, total: 3 })).toBe('2 não aconteceram')
  })
})
