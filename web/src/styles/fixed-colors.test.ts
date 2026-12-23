import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')

const alwaysTheSame: Record<string, string[]> = {
  'features/careers/pages-editor.css': [
    '#16171b',
    '#2b2c33',
    '#b7b8c0',
    '#d4d5db',
    '#e9e9ec',
    '#f2c879',
    '#ff9d8f',
    '#ffffff',
  ],
  'features/learning/learning.css': ['#000', '#23786d', '#2b6ea6', '#2f7a4f'],
  'features/recruiting/recruiting.css': ['#000', '#121314'],
  'features/settings/settings.css': ['#1a1b1e', '#3a3c44'],
}

const palette = new Set(['styles/cera-colors.css', 'styles/cera-theme.css', 'styles/colmeia.css'])

function stylesheets(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return stylesheets(path)
    return entry.name.endsWith('.css') ? [relative(root, path)] : []
  })
}

const files = stylesheets(root).filter((file) => !palette.has(file))

describe('fixed colours', () => {
  it.each(files)('%s takes its colours from the tokens', (file) => {
    const css = readFileSync(join(root, file), 'utf8').toLowerCase()
    const fixed = new Set(css.match(/#[0-9a-f]{3,8}\b/g) ?? [])
    expect([...fixed].sort()).toEqual(alwaysTheSame[file] ?? [])
    expect(css).not.toMatch(/rgba?\(\s*(255|38)[\s,]/)
  })

  it('writes no text or line in the action fill, which has no contrast on a dark surface', () => {
    for (const file of files) {
      const css = readFileSync(join(root, file), 'utf8')
      expect(css, file).not.toMatch(
        /^\s*(color|fill|stroke|outline): [^;]*var\(--(person|anil|cera-action)\)/m,
      )
    }
  })
})
