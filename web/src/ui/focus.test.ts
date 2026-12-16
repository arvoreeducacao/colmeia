import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function rule(file: string, selector: string): string {
  const css = readFileSync(join(import.meta.dirname, file), 'utf8')
  const start = css.indexOf(`\n${selector}`)
  expect(start).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start))
}

describe('focus', () => {
  it('draws the field edge in the solid grey focus colour, which keeps 3:1 against the card', () => {
    const body = rule('form-controls.css', '.e-control:focus-visible,')
    expect(body).toContain('border-color: var(--focus);')
    expect(body).not.toContain('--focus-edge')
  })

  it.each([
    ['ui.css', '.e-btn:focus-visible {'],
    ['ai.css', '.e-choice:focus-visible {'],
  ])('rings a focused %s %s in the same solid grey', (file, selector) => {
    const body = rule(file, selector)
    expect(body).toContain('0 0 0 1px var(--focus)')
    expect(body).not.toContain('rgb(28 29 34 / 0.45)')
  })
})
