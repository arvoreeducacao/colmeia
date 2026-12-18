import { describe, expect, it } from 'vitest'
import { AA, contrast, mix, parseHex, toHex } from './color.js'
import { arvoreTheme, currentTheme, type OrgTheme, themeStyle, themeTokens } from './index.js'

const theme = (patch: Partial<OrgTheme> = {}): OrgTheme => ({ ...arvoreTheme, ...patch })

describe('colour helpers', () => {
  it('reads and writes hex colours and mixes them', () => {
    expect(parseHex('#45d0c1')).toEqual({ r: 69, g: 208, b: 193 })
    expect(toHex({ r: 69, g: 208, b: 193 })).toBe('#45D0C1')
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080')
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 0)
  })
})

describe('theme tokens', () => {
  it('keeps the text colour of the action readable on the surface, light and dark', () => {
    for (const primary of ['#45D0C1', '#FFC21A', '#26326B', '#E11D48']) {
      const { light, dark } = themeTokens(theme({ primary }))
      expect(
        contrast(light['--brand-action-text'] as string, light['--brand-surface'] as string),
      ).toBeGreaterThanOrEqual(AA)
      expect(
        contrast(dark['--brand-action-text'] as string, dark['--brand-surface'] as string),
      ).toBeGreaterThanOrEqual(AA)
    }
  })

  it('puts dark text on a light action and white text on a dark one', () => {
    expect(themeTokens(theme({ primary: '#FFC21A', onPrimary: null })).light['--brand-on-action']).toBe(
      '#1B1D23',
    )
    expect(themeTokens(theme({ primary: '#26326B', onPrimary: null })).light['--brand-on-action']).toBe(
      '#FFFFFF',
    )
  })

  it('uses the saved text colour on the primary only when it reads on it', () => {
    expect(themeTokens(theme()).light['--brand-on-action']).toBe('#053B4B')
    expect(themeTokens(theme()).dark['--brand-on-action']).toBe('#053B4B')
    expect(themeTokens(theme({ primary: '#26326B', onPrimary: '#053B4B' })).light['--brand-on-action']).toBe(
      '#FFFFFF',
    )
  })

  it('derives a ten step scale and repeats the primary when there is no accent', () => {
    const { light } = themeTokens(theme({ accent: null }))
    expect(light['--brand-500']).toBe('#5CDDCF')
    expect(light['--brand-accent']).toBe('#5CDDCF')
    expect(Object.keys(light).filter((name) => /^--brand-\d+$/.test(name))).toHaveLength(10)
  })

  it('follows the chosen neutral tone, corners and fonts', () => {
    const { light } = themeTokens(theme({ neutral: 'warm', radius: 'sharp', font: 'system' }))
    expect(light['--brand-bg']).toBe('#F4F4F2')
    expect(light['--brand-radius']).toBe('6px')
    expect(light['--brand-font']).toMatch(/^system-ui/)
    expect(light['--brand-font-display']).toMatch(/^"Fraunces"/)
  })
})

describe('theme style', () => {
  it('writes the font faces, the light root and the dark variant', () => {
    const css = themeStyle(arvoreTheme)
    expect(css).toContain('url("/assets/fonts/figtree.woff2")')
    expect(css).toContain('url("/assets/fonts/fraunces.woff2")')
    expect(css).toContain(':root { --brand-50:')
    expect(css).toContain('@media (prefers-color-scheme: dark)')
    expect(css).toContain(':root[data-theme="dark"]')
    expect(css).not.toContain('<')
  })

  it('loads no font file for the system font', () => {
    expect(themeStyle(theme({ font: 'system', displayFont: 'system' }))).not.toContain('@font-face')
  })

  it('serves the open-source Colmeia theme while nothing is stored', async () => {
    expect((await currentTheme()).name).toBe('Colmeia')
  })
})
