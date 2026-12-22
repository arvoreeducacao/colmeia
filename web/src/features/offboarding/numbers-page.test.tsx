import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ExitCounts, ExitNumbers } from '../../../../src/offboarding/numbers-model.js'
import { ExitNumbersView, rangeText, shownCounts, talksDetail } from './numbers-page.js'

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
  period: 'last_12_months',
  years: ['2027', '2026'],
  from: '2026-01-13',
  to: '2027-01-12',
  company: counts(),
  areas: [
    {
      id: 'sales',
      name: 'Vendas',
      ...counts({
        exits: 14,
        previous: null,
        decided: null,
        talks: null,
        reasons: [{ of: 'all', cut: { rows: [], rest: 14, unnamed: 0 } }],
      }),
    },
    { id: 'tech', name: 'Tecnologia', ...counts({ exits: 9, previous: 6 }) },
  ],
  otherAreas: 11,
  ...patch,
})

const render = (data: ExitNumbers, area = 'all') =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ExitNumbersView data={data} area={area} onChange={() => undefined} />
    </MemoryRouter>,
  )

describe('the numbers of the exits', () => {
  it('shows the totals, the areas and the reasons, with the small groups added up', () => {
    const html = render(numbers())
    expect(html).toContain('21 nos mesmos dias do ano anterior')
    expect(html).toContain('68% das saídas')
    expect(html).toContain('9 de 12')
    expect(html).toContain('2 sem registro · 1 não aconteceu')
    expect(html).toContain('menos de 5')
    expect(html).toContain('Outras áreas')
    expect(html).toContain('Crescimento na carreira')
    expect(html).toContain('Outros motivos')
    expect(html).toContain('2 sem motivo registrado.')
  })

  it('shows one area, without what comes from few exits', () => {
    const html = render(numbers(), 'sales')
    expect(html).not.toContain('Outras áreas')
    expect(html).toContain('menos de 5 nos mesmos dias do ano anterior')
    expect(html).toContain('Quem pediu para sair e as outras saídas aparecem com 5 ou mais de cada.')
    expect(html).not.toContain('Conversas registradas')
    expect(html).toContain('De todas as saídas da área')
    expect(html).toContain('Nenhum motivo chegou a 5 saídas.')
    expect(html).not.toContain('Outros motivos')
  })

  it('goes back to the company when the area is not in the period', () => {
    expect(shownCounts(numbers(), 'finance')).toMatchObject({ area: 'all', counts: { exits: 34 } })
    expect(shownCounts(numbers(), 'tech')).toMatchObject({ area: 'tech', counts: { exits: 9 } })
  })

  it('shows only the total below five exits, and says when nobody left', () => {
    const few = counts({ exits: 3, decided: null, reasons: [] })
    const html = render(numbers({ company: few, areas: [], otherAreas: 3 }))
    expect(html).toContain('Área e motivo aparecem a partir de 5 saídas no período.')
    expect(html).not.toContain('Outras áreas')
    const none = counts({ exits: 0, previous: 0, decided: null, reasons: [] })
    expect(render(numbers({ company: none, areas: [], otherAreas: 0 }))).toContain(
      'Ninguém saiu neste período',
    )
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
    expect(rangeText(numbers())).toBe('De 13 de janeiro de 2026 a 12 de janeiro de 2027')
    expect(talksDetail({ recorded: 0, leftOut: 0, total: 0 })).toBe('Ninguém com o registro no período')
    expect(talksDetail({ recorded: 4, leftOut: 0, total: 4 })).toBe('Todas registradas')
    expect(talksDetail({ recorded: 1, leftOut: 2, total: 3 })).toBe('2 não aconteceram')
  })
})
