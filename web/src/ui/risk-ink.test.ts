import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8')

function rule(file: string, selector: string): string {
  const css = read(file)
  const start = css.indexOf(`\n${selector} {`)
  expect(start).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start))
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const token = (name: string) =>
  read('../styles/colmeia.css').match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1] ?? ''

describe('risk ink', () => {
  it('reads at AA for small text on the canvas, the card and the selected row', () => {
    for (const surface of ['canvas', 'card', 'sel']) {
      expect(contrast(token('st-risk-ink'), token(surface))).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('colours the error text of the shared controls', () => {
    expect(rule('form-controls.css', '.e-field-error')).toContain('color: var(--st-risk-ink);')
    expect(rule('form-controls.css', '.e-menu-item.is-danger')).toContain('color: var(--st-risk-ink);')
    expect(rule('ui.css', '.e-audio-error')).toContain('color: var(--st-risk-ink);')
  })

  it('leaves no hard-coded error red in pages, settings, reviews and time off', () => {
    for (const file of [
      '../features/careers/pages-editor.css',
      '../features/settings/settings.css',
      '../features/reviews/reviews.css',
      '../features/time/time.css',
    ]) {
      expect(read(file)).not.toMatch(/#a5301f/i)
    }
  })

  it('writes small error text in risk ink, not in the lighter risk dot colour', () => {
    expect(rule('../features/recruiting/recruiting.css', '.rc-error')).toContain('color: var(--st-risk-ink);')
    expect(rule('../features/leadership/leadership.css', '.ld-problem')).toContain(
      'color: var(--st-risk-ink);',
    )
    expect(rule('../features/careers/careers.css', '.cp-form-error')).toContain('color: var(--st-risk-ink);')
  })

  it('leaves no hard-coded error red in the shared controls', () => {
    for (const file of ['form-controls.css', 'ui.css']) {
      expect(read(file)).not.toMatch(/#a5301f|#b23a2b/i)
    }
  })
})
