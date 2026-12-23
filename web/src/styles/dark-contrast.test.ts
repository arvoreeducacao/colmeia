import { describe, expect, it } from 'vitest'
import { contrast } from '../../../src/theme/color.js'
import { type ThemeMode, themeToken } from './theme-token.js'

const token = (name: string, mode: ThemeMode) => themeToken(name, 'indigo', mode)

describe.each<ThemeMode>(['light', 'dark'])('text on the %s theme', (mode) => {
  it.each(['ink', 'ink-2', 'mark', 'st-warn-ink', 'st-risk-ink', 'st-ok-ink'])(
    'reads --%s at AA on the canvas, the card and the selected row',
    (name) => {
      for (const surface of ['canvas', 'card', 'sel']) {
        expect(contrast(token(name, mode), token(surface, mode)), surface).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  it('reads the labels on the action, on a mark and on the ink at AA', () => {
    expect(contrast(token('person-ink', mode), token('person', mode))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('mark-ink', mode), token('mark', mode))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('card', mode), token('ink', mode))).toBeGreaterThanOrEqual(4.5)
  })

  it('shows a mark and the status dots at 3:1 on the card', () => {
    for (const name of ['mark', 'st-ok', 'st-risk', 'st-idle']) {
      expect(contrast(token(name, mode), token('card', mode)), name).toBeGreaterThanOrEqual(3)
    }
  })
})
