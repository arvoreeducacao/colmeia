import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HelpTip } from './help-tip.js'

function cssRule(selector: string): string {
  const css = readFileSync(join(import.meta.dirname, 'ui.css'), 'utf8')
  const start = css.indexOf(`\n${selector} {`)
  expect(start).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start))
}

describe('help tip', () => {
  it('ties the text to the button', () => {
    const html = renderToStaticMarkup(<HelpTip label="How we count" text="Working days of the month." />)
    const id = html.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(id).toBeTruthy()
    expect(html).toContain(`role="tooltip" id="${id}"`)
    expect(html).toContain('aria-label="How we count"')
    expect(html).toContain('<span class="e-help">')
  })

  it('opens toward the inside when it sits at the right edge', () => {
    const html = renderToStaticMarkup(
      <HelpTip label="How we count" text="Working days of the month." align="end" />,
    )
    expect(html).toContain('<span class="e-help e-help-end">')
    expect(cssRule('.e-help-end .e-help-tip')).toContain('right: 0;')
  })

  it('opens below when the question mark sits at the top of a scrolling area', () => {
    const html = renderToStaticMarkup(
      <HelpTip label="How we count" text="Working days of the month." align="end" side="below" />,
    )
    expect(html).toContain('<span class="e-help e-help-end e-help-below">')
    expect(cssRule('.e-help-below .e-help-tip')).toContain('top: calc(100% + 6px);')
  })

  it('takes no room while closed, so a tip near the edge never widens the page', () => {
    const closed = cssRule('.e-help-tip')
    expect(closed).toContain('display: none;')
    expect(closed).not.toContain('visibility')
  })
})
