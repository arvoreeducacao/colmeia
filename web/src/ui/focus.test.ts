import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

function rule(file: string, selector: string): string {
  const css = readFileSync(join(import.meta.dirname, file), 'utf8')
  const start = css.indexOf(`\n${selector}`)
  expect(start).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start))
}

const webSource = join(import.meta.dirname, '..')

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return cssFiles(path)
    return entry.name.endsWith('.css') ? [path] : []
  })
}

function focusRulesWithEdge(css: string): string[] {
  const found: string[] = []
  for (const match of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const selector = (match[1] ?? '').trim().replace(/\s+/g, ' ')
    if (selector.includes(':focus') && (match[2] ?? '').includes('--focus-edge')) found.push(selector)
  }
  return found
}

describe('focus', () => {
  it('never draws a focus state with the resting edge colour, which falls below 3:1', () => {
    const offenders = cssFiles(webSource).flatMap((file) =>
      focusRulesWithEdge(readFileSync(file, 'utf8')).map(
        (selector) => `${relative(webSource, file)}: ${selector}`,
      ),
    )
    expect(offenders).toEqual([])
  })

  it('finds a focus rule that still uses the resting edge colour', () => {
    expect(
      focusRulesWithEdge(
        '.a:hover {\n  border-color: var(--focus-edge);\n}\n.a:focus-visible,\n.b:focus-within {\n  border-color: var(--focus-edge);\n}',
      ),
    ).toEqual(['.a:focus-visible, .b:focus-within'])
  })

  it('draws the search field of a searchable select like any other field', () => {
    const body = rule('form-controls.css', '.e-command-input:focus-visible {')
    expect(body).toContain('border-color: var(--focus);')
    expect(body).toContain('box-shadow: 0 0 0 3px var(--focus-ring);')
  })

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
