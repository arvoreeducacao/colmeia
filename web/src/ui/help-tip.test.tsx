import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HelpTip, tipPlacement } from './help-tip.js'

describe('help tip', () => {
  it('ties the text to the button, even while the tip is closed', () => {
    const html = renderToStaticMarkup(<HelpTip label="How we count" text="Working days of the month." />)
    const id = html.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(id).toBeTruthy()
    expect(html).toContain(`<span id="${id}" class="e-visually-hidden">Working days of the month.</span>`)
    expect(html).toContain('aria-label="How we count"')
    expect(html).toContain('data-state="closed"')
  })

  it('opens above and centred unless asked to open below or toward the inside', () => {
    expect(tipPlacement('center', 'above')).toEqual({ side: 'top', align: 'center' })
    expect(tipPlacement('end', 'below')).toEqual({ side: 'bottom', align: 'end' })
  })
})
