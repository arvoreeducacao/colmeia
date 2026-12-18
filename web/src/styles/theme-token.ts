import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8')

const hexOf = (css: string, name: string) =>
  css.match(new RegExp(`--${name}: (#[0-9A-Fa-f]{6});`))?.[1]?.toLowerCase() ?? ''

export function themeToken(name: string, palette = 'indigo'): string {
  const value = read('colmeia.css').match(new RegExp(`--${name}: ([^;]+);`))?.[1]?.trim() ?? ''
  const cera = value.match(/^var\(--(cera-[a-z0-9-]+)\)$/)?.[1]
  if (!cera) return value.toLowerCase()
  const colors = read('cera-colors.css')
  const block = colors.slice(colors.indexOf(`[data-cera-palette="${palette}"] {`))
  return hexOf(block.slice(0, block.indexOf('}')), cera) || hexOf(colors, cera)
}
