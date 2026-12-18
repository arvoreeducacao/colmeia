import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AiBuilding, AiBuildingSections, buildingOrder } from './ai-building.js'

const sections = [
  { key: 'one', numbered: true, blocks: [{ kind: 'heading' }, { kind: 'text', lines: 2 }] },
  {
    key: 'two',
    blocks: [
      { kind: 'field', height: 80 },
      { kind: 'chips', count: 3 },
    ],
  },
] as const

describe('buildingOrder', () => {
  it('numbers every block in reading order from the offset', () => {
    expect(buildingOrder(sections)).toEqual([
      [0, 1],
      [2, 3],
    ])
    expect(buildingOrder(sections, 2)).toEqual([
      [2, 3],
      [4, 5],
    ])
  })
})

describe('AiBuilding', () => {
  it('announces the status once and hides the blueprint from screen readers', () => {
    const html = renderToStaticMarkup(
      <AiBuilding label="Escrevendo o PDI" startedAt={0} sections={sections} />,
    )
    expect(html).toContain('aria-label="Escrevendo o PDI"')
    expect(html.match(/role="status"/g)).toHaveLength(1)
    expect(html).toContain('e-ai-mark is-working')
    expect(html).toContain('class="e-ai-build-sections" aria-hidden="true"')
  })

  it('draws the page shape with the final sizes', () => {
    const html = renderToStaticMarkup(<AiBuildingSections sections={sections} />)
    expect(html).toContain('e-ai-build-section is-numbered')
    expect(html).toContain('<span class="e-ai-build-number">1</span>')
    expect(html).toContain('height:80px')
    expect(html.match(/is-chip/g)).toHaveLength(3)
    expect(html.match(/is-line/g)).toHaveLength(2)
    expect(html).toContain('width:58%')
  })
})
