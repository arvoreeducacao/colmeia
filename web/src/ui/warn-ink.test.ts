import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { themeToken } from '../styles/theme-token.js'

const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8')
const tokens = read('../styles/colmeia.css')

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

const token = (name: string) => themeToken(name)

describe('warning ink, AI wash and hover', () => {
  it('reads the warning ink at AA for small text on the canvas, the card and the selected row', () => {
    for (const surface of ['canvas', 'card', 'sel']) {
      expect(contrast(token('st-warn-ink'), token(surface))).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('washes AI work with the AI wash, with no second anil wash token', () => {
    expect(tokens).not.toContain('--anil-wash')
    expect(read('../features/settings/settings.css')).toContain('background: var(--ai-wash);')
  })

  it('marks the approval of people in the action colour and the unsaved note in warning ink', () => {
    const css = read('../features/settings/settings.css')
    expect(css).not.toMatch(/#8a5d0b/i)
    expect(css.slice(css.indexOf('\n.st-approval {'))).toMatch(/^[^}]*color: var\(--mark\);/)
    const admission = read('../features/admission/admission.css')
    expect(admission.slice(admission.indexOf('\n.adm-step-approval {'))).toMatch(
      /^[^}]*color: var\(--mark\);/,
    )
  })

  it('draws hover from the hover tokens, with no hard-coded grey in the shared controls', () => {
    expect(tokens).toContain('--hover: color-mix(in srgb, var(--canvas) 45%, var(--card));')
    expect(tokens).toContain('--line-hover: color-mix(in srgb, var(--line) 78%, var(--faint));')
    for (const file of ['ui.css', 'form-controls.css']) {
      expect(read(file)).not.toMatch(/#fafaf8|#d9d9d4|#d3d3ce|border-radius: 7px/i)
    }
  })

  it('leaves no hard-coded warning brown or inline anil wash in admission, tracks, leadership and settings', () => {
    for (const file of [
      '../features/admission/admission.css',
      '../features/learning/learning.css',
      '../features/leadership/leadership.css',
      '../features/settings/settings.css',
    ]) {
      const css = read(file)
      expect(css).not.toMatch(/#8a5a00|#9a5300/i)
      expect(css).not.toContain('color-mix(in srgb, var(--anil) 6%, var(--card))')
    }
  })
})
