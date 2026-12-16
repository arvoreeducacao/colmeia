import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FilterTabs } from './filter-tabs.js'

const tabs = [
  { id: 'open', label: 'Abertas', count: 12 },
  { id: 'closed', label: 'Fechadas', count: 1234 },
] as const

describe('FilterTabs', () => {
  it('shows each count once it is known', () => {
    const html = renderToStaticMarkup(
      <FilterTabs label="Situação" tabs={tabs} value="open" onChange={() => {}} />,
    )
    expect(html).toContain('<b class="e-num">12</b>')
    expect(html).toContain('<b class="e-num">1.234</b>')
    expect(html).not.toContain('e-choice-count-bone')
  })

  it('holds the place of the counts with a bone while they load', () => {
    const html = renderToStaticMarkup(
      <FilterTabs label="Situação" tabs={tabs} value="open" onChange={() => {}} countsLoading />,
    )
    expect(html.match(/class="sk-bone e-choice-count-bone" aria-hidden="true"/g)).toHaveLength(2)
    expect(html).not.toContain('<b class="e-num">')
  })

  it('keeps the bone the width of a short number, above the full-width skeleton bone that loads later', () => {
    const css = readFileSync(join(import.meta.dirname, 'ui.css'), 'utf8')
    const start = css.indexOf('\n.sk-bone.e-choice-count-bone {')
    expect(start).toBeGreaterThan(-1)
    expect(css.slice(start, css.indexOf('}', start))).toContain('width: 18px;')
  })
})
