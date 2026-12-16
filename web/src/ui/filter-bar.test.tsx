import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FilterBar, focusFirstFilter } from './filter-bar.js'
import { SearchField } from './search-field.js'

const render = (filtering: boolean) =>
  renderToStaticMarkup(
    <FilterBar label="Filtrar pessoas" count="3 pessoas" filtering={filtering} onClear={() => {}}>
      <SearchField label="Buscar por nome" value="" onChange={() => {}} />
    </FilterBar>,
  )

describe('FilterBar', () => {
  it('groups the filters under a named fieldset and announces the count of rows that match', () => {
    const html = render(false)
    expect(html).toMatch(
      /^<fieldset class="e-toolbar"><legend class="e-visually-hidden">Filtrar pessoas<\/legend>/,
    )
    expect(html).toContain('<label class="e-search">')
    expect(html).toContain('<span class="e-toolbar-count e-num" role="status">3 pessoas</span>')
    expect(html).not.toContain('Limpar filtros')
  })

  it('offers to clear the filters only while one is on', () => {
    expect(render(true)).toMatch(
      /<button type="button" class="e-toolbar-clear"><svg[^>]*>.*<\/svg>Limpar filtros<\/button>/,
    )
  })

  it('sends focus to the first filter after the clear button goes away', () => {
    const asked: string[] = []
    let focused = false
    focusFirstFilter({
      querySelector: ((selector: string) => {
        asked.push(selector)
        return {
          focus: () => {
            focused = true
          },
        }
      }) as unknown as HTMLFieldSetElement['querySelector'],
    })
    expect(asked).toEqual(['input, select, textarea, button, [role="combobox"]'])
    expect(focused).toBe(true)
    expect(() => focusFirstFilter(null)).not.toThrow()
  })
})
