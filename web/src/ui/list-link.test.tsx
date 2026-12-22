import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  hasLanded,
  listSearchOf,
  pageOf,
  urlValues,
  useListSearch,
  useUrlChoice,
  withParam,
} from './list-link.js'

function Probe() {
  const [filter] = useUrlChoice('filter', ['all', 'late'], 'all')
  return (
    <p>
      {filter} {useListSearch('?month=2026-12')}
    </p>
  )
}

const render = (entry: string | { pathname: string; state: unknown }) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[entry]}>
      <Probe />
    </MemoryRouter>,
  )

describe('list link', () => {
  it('reads the filter from the address and ignores an unknown one', () => {
    expect(render('/?filter=late')).toContain('late')
    expect(render('/?filter=nope')).toContain('all')
  })

  it('goes back to the filtered list, or to the fallback when the page was opened directly', () => {
    expect(render({ pathname: '/', state: { listSearch: '?filter=late' } })).toContain('?filter=late')
    expect(render('/')).toContain('?month=2026-12')
    expect(listSearchOf({ listSearch: 3 })).toBeNull()
  })

  it('keeps what was typed until the address catches up, so no letter is lost', () => {
    const defaults = { q: '', page: '1' }
    const landed = urlValues(new URLSearchParams('q=re&other=x'), defaults)
    expect(landed).toEqual({ q: 're', page: '1' })
    expect(hasLanded({ q: 'renata' }, landed)).toBe(false)
    expect(hasLanded({ q: 're', page: '1' }, landed)).toBe(true)
  })

  it('reads the page number and falls back to the first', () => {
    expect(pageOf('3')).toBe(3)
    expect(pageOf('0')).toBe(1)
    expect(pageOf('abc')).toBe(1)
  })

  it('keeps the other parameters and drops the default value', () => {
    const params = new URLSearchParams('month=2026-12&filter=late')
    expect(withParam(params, 'filter', 'all', 'all').toString()).toBe('month=2026-12')
    expect(withParam(params, 'q', 'ana', '').toString()).toBe('month=2026-12&filter=late&q=ana')
  })
})
