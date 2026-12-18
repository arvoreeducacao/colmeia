import { describe, expect, it } from 'vitest'
import { arvoreTheme, currentTheme, type OrgTheme, pairKeys, themeStyle, themeTokens } from './index.js'
import { ceraPairs } from './pairs.js'

const theme = (patch: Partial<OrgTheme> = {}): OrgTheme => ({ ...arvoreTheme, ...patch })

describe('theme tokens', () => {
  it('copies the chosen Cera pair one to one, light and dark', () => {
    for (const key of pairKeys) {
      const pair = ceraPairs.find((candidate) => candidate.key === key)
      const { light, dark } = themeTokens(theme({ pair: key }))
      expect(light['--brand-action']).toBe(pair?.tokens.light.action)
      expect(light['--brand-on-action']).toBe(pair?.tokens.light.onAction)
      expect(light['--brand-action-text']).toBe(pair?.tokens.light.actionText)
      expect(light['--brand-surface']).toBe(pair?.grays.light.surface)
      expect(light['--brand-ink-2']).toBe(pair?.grays.light.ink2)
      expect(dark['--brand-action-text']).toBe(pair?.tokens.dark.actionText)
      expect(dark['--brand-bg']).toBe(pair?.grays.dark.bg)
    }
  })

  it('puts Árvore on Petróleo and the open-source default on Anil', async () => {
    expect(arvoreTheme.pair).toBe('petrol')
    expect((await currentTheme()).pair).toBe('indigo')
  })

  it('follows the chosen corners and fonts', () => {
    const { light } = themeTokens(theme({ radius: 'sharp', font: 'system' }))
    expect(light['--brand-radius']).toBe('6px')
    expect(light['--brand-font']).toMatch(/^system-ui/)
    expect(light['--brand-font-display']).toMatch(/^"Fraunces"/)
  })
})

describe('theme style', () => {
  it('writes the font faces, fixed status colours, the light root and the dark variant', () => {
    const css = themeStyle(arvoreTheme)
    expect(css).toContain('url("/assets/fonts/figtree.woff2")')
    expect(css).toContain('url("/assets/fonts/fraunces.woff2")')
    expect(css).toContain(':root { --cera-ok: #0E9384;')
    expect(css).toContain('--brand-action: #05585F;')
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
