import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type ThemeMode = 'light' | 'dark'

const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8')

const valueOf = (css: string, name: string) => css.match(new RegExp(`--${name}: ([^;]+);`))?.[1]?.trim() ?? ''

function blockOf(css: string, opening: string): string {
  const start = css.indexOf(opening)
  return start === -1 ? '' : css.slice(start, css.indexOf('}', start))
}

function paletteToken(name: string, palette: string, mode: ThemeMode): string {
  const colors = read('cera-colors.css')
  const opening =
    mode === 'dark'
      ? `[data-theme="dark"] [data-cera-palette="${palette}"]`
      : `\n[data-cera-palette="${palette}"] {`
  return (valueOf(blockOf(colors, opening), name) || valueOf(colors, name)).toLowerCase()
}

export function themeToken(name: string, palette = 'indigo', mode: ThemeMode = 'light'): string {
  const css = read('colmeia.css')
  const dark = mode === 'dark' ? valueOf(blockOf(css, ':root[data-theme="dark"] {'), name) : ''
  const value = dark || valueOf(blockOf(css, ':root {'), name)
  const cera = value.match(/^var\(--(cera-[a-z0-9-]+)\)$/)?.[1]
  return cera ? paletteToken(cera, palette, mode) : value.toLowerCase()
}
