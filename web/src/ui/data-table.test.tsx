import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { byText, compareText, DataTable, dataColumns, sortLabel } from './data-table.js'

type Fruit = { id: string; name: string; weight: number }

const column = dataColumns<Fruit>()
const columns = column.columns([
  column.accessor('name', { header: 'Nome', sortFn: byText, meta: { label: 'Nome' } }),
  column.accessor('weight', { header: 'Peso', meta: { label: 'Peso', numeric: true } }),
])

const fruits: Fruit[] = [
  { id: 'b', name: 'Banana', weight: 120 },
  { id: 'a', name: 'Açaí', weight: 4 },
]

describe('data table', () => {
  it('sorts text the Portuguese way, ignoring accents and case, with numbers in order', () => {
    const names = ['Ícaro', 'igor', 'Henrique', 'Álvaro']
    expect([...names].sort(compareText)).toEqual(['Álvaro', 'Henrique', 'Ícaro', 'igor'])
    expect(compareText('Squad 2', 'Squad 10')).toBeLessThan(0)
  })

  it('tells how each column is sorted', () => {
    expect(sortLabel('Time', false)).toBe('Ordenar por Time')
    expect(sortLabel('Time', 'asc')).toBe('Ordenado por Time, em ordem crescente')
    expect(sortLabel('Time', 'desc')).toBe('Ordenado por Time, em ordem decrescente')
  })

  it('keeps the given order, with a sort button per header and numbers in tabular figures', () => {
    const html = renderToStaticMarkup(<DataTable columns={columns} rows={fruits} rowId={(row) => row.id} />)
    expect(html).toContain('<table class="e-tbl e-data">')
    expect(html).toContain('<button type="button" class="e-sort" title="Ordenar por Nome">Nome')
    expect(html).toContain('<td data-label="Peso" class="e-num">120</td>')
    expect(html.indexOf('Banana')).toBeLessThan(html.indexOf('Açaí'))
  })

  it('can start sorted by a column', () => {
    const html = renderToStaticMarkup(
      <DataTable
        columns={columns}
        rows={fruits}
        rowId={(row) => row.id}
        initialSorting={[{ id: 'name', desc: false }]}
      />,
    )
    expect(html.indexOf('Açaí')).toBeLessThan(html.indexOf('Banana'))
    expect(html).toContain('aria-sort="ascending"')
  })
})
