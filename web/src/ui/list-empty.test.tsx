import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ListEmpty } from './list-empty.js'

describe('ListEmpty', () => {
  it('says why the list is empty and offers the way back', () => {
    const html = renderToStaticMarkup(
      <ListEmpty title="Ninguém com esses filtros." onClear={() => undefined} />,
    )
    expect(html).toContain('Ninguém com esses filtros.')
    expect(html).toContain('Limpar filtros')
  })

  it('names the search when only the search hides the rows', () => {
    const html = renderToStaticMarkup(
      <ListEmpty title="Ninguém com essa busca." clears="search" onClear={() => undefined} />,
    )
    expect(html).toContain('Limpar busca')
    expect(html).not.toContain('Limpar filtros')
  })

  it('offers no way back when there is nothing to clear', () => {
    const html = renderToStaticMarkup(<ListEmpty title="Nada desta origem ainda." />)
    expect(html).not.toContain('<button')
  })
})
