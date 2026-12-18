import { ceraPairs } from './pairs.js'
import type { ImageSlot, StoredTheme, ThemeStore } from './store.js'

export const fontIds = ['figtree', 'fraunces', 'system'] as const
export type FontId = (typeof fontIds)[number]

export type CeraPairKey = (typeof ceraPairs)[number]['key']
export const pairKeys = ceraPairs.map((pair) => pair.key) as CeraPairKey[]

export const reservedPairs: Partial<Record<CeraPairKey, string>> = {
  honey: 'Pólen',
  graphite: 'app sem nome',
}

export const radiusStyles = ['sharp', 'soft', 'round'] as const
export type RadiusStyle = (typeof radiusStyles)[number]

export type OrgTheme = {
  name: string
  logo: { light: string | null; dark: string | null }
  mark: string | null
  pair: CeraPairKey
  font: FontId
  displayFont: FontId
  radius: RadiusStyle
}

export type ThemeTokens = Record<string, string>

export const statusColours: ThemeTokens = {
  '--cera-ok': '#0E9384',
  '--cera-warning': '#C7861C',
  '--cera-error': '#C2372B',
  '--cera-info': '#2F6FE0',
}

export function pairOf(key: CeraPairKey) {
  return (
    ceraPairs.find((pair) => pair.key === key) ??
    (ceraPairs.find((pair) => pair.key === 'indigo') as (typeof ceraPairs)[number])
  )
}

const radii: Record<RadiusStyle, { radius: string; control: string; small: string; sheet: string }> = {
  sharp: { radius: '6px', control: '6px', small: '4px', sheet: '12px' },
  soft: { radius: '12px', control: '10px', small: '6px', sheet: '22px' },
  round: { radius: '16px', control: '999px', small: '8px', sheet: '28px' },
}

const fonts: Record<FontId, { family: string; file: string | null; weight: string }> = {
  figtree: { family: '"Figtree"', file: 'figtree', weight: '300 900' },
  fraunces: { family: '"Fraunces"', file: 'fraunces', weight: '100 900' },
  system: { family: 'system-ui', file: null, weight: '' },
}

const fallback: Record<FontId, string> = {
  figtree: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  fraunces: 'Georgia, serif',
  system: '-apple-system, "Segoe UI", sans-serif',
}

function fontStack(id: FontId): string {
  return id === 'system' ? `system-ui, ${fallback.system}` : `${fonts[id].family}, ${fallback[id]}`
}

function modeTokens(theme: OrgTheme, mode: 'light' | 'dark'): ThemeTokens {
  const pair = pairOf(theme.pair)
  const grays = pair.grays[mode]
  const tokens = pair.tokens[mode]
  return {
    '--brand-action': tokens.action,
    '--brand-on-action': tokens.onAction,
    '--brand-action-text': tokens.actionText,
    '--brand-action-soft': tokens.actionSoft,
    '--brand-bg': grays.bg,
    '--brand-surface': grays.surface,
    '--brand-ink': grays.ink,
    '--brand-ink-2': grays.ink2,
    '--brand-ink-3': grays.ink3,
    '--brand-line': grays.line,
    '--brand-line-soft': grays.lineSoft,
    '--brand-empty': grays.empty,
    '--brand-radius': radii[theme.radius].radius,
    '--brand-radius-control': radii[theme.radius].control,
    '--brand-radius-small': radii[theme.radius].small,
    '--brand-radius-sheet': radii[theme.radius].sheet,
    '--brand-font': fontStack(theme.font),
    '--brand-font-display': fontStack(theme.displayFont),
  }
}

export function themeTokens(theme: OrgTheme): { light: ThemeTokens; dark: ThemeTokens } {
  return { light: modeTokens(theme, 'light'), dark: modeTokens(theme, 'dark') }
}

function block(selector: string, tokens: ThemeTokens): string {
  return `${selector} { ${Object.entries(tokens)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ')} }`
}

function fontFaces(theme: OrgTheme): string {
  return [...new Set([theme.font, theme.displayFont])]
    .flatMap((id) => {
      const font = fonts[id]
      if (!font.file) return []
      return [
        `@font-face { font-family: ${font.family}; src: url("/assets/fonts/${font.file}.woff2") format("woff2"); font-weight: ${font.weight}; font-display: swap; }`,
      ]
    })
    .join('\n')
}

export function themeStyle(theme: OrgTheme): string {
  const { light, dark } = themeTokens(theme)
  return [
    fontFaces(theme),
    block(':root', { ...statusColours, ...light }),
    `@media (prefers-color-scheme: dark) { ${block(':root:not([data-theme="light"])', dark)} }`,
    block(':root[data-theme="dark"]', dark),
  ]
    .filter(Boolean)
    .join('\n')
}

export function lightThemeStyle(theme: OrgTheme): string {
  return [fontFaces(theme), block(':root', { ...statusColours, ...themeTokens(theme).light })]
    .filter(Boolean)
    .join('\n')
}

export const arvoreTheme: OrgTheme = {
  name: 'Árvore',
  logo: { light: null, dark: null },
  mark: null,
  pair: 'petrol',
  font: 'figtree',
  displayFont: 'fraunces',
  radius: 'soft',
}

export const colmeiaTheme: OrgTheme = {
  name: 'Colmeia',
  logo: { light: null, dark: null },
  mark: null,
  pair: 'indigo',
  font: 'figtree',
  displayFont: 'figtree',
  radius: 'sharp',
}

const CACHE_MS = 30_000
let source: ThemeStore | null = null
let cached: { at: number; theme: OrgTheme; stored: boolean } | null = null

export function setThemeStore(store: ThemeStore | null): void {
  source = store
  cached = null
}

export function forgetTheme(): void {
  cached = null
}

function imageUrl(slot: ImageSlot, version: string | undefined): string | null {
  return version ? `/public/theme/images/${slot}?v=${encodeURIComponent(version)}` : null
}

export function fromStored(stored: StoredTheme): OrgTheme {
  return {
    name: stored.name,
    logo: {
      light: imageUrl('logo_light', stored.images.logo_light),
      dark: imageUrl('logo_dark', stored.images.logo_dark),
    },
    mark: imageUrl('mark', stored.images.mark),
    pair: stored.pair,
    font: stored.font,
    displayFont: stored.displayFont,
    radius: stored.radius,
  }
}

async function load(): Promise<{ theme: OrgTheme; stored: boolean }> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached
  const stored = source ? await source.get().catch(() => null) : null
  cached = { at: Date.now(), theme: stored ? fromStored(stored) : colmeiaTheme, stored: stored !== null }
  return cached
}

export async function currentTheme(): Promise<OrgTheme> {
  return (await load()).theme
}

const ceraNames: [string, string][] = [
  ['--cera-action', '--brand-action'],
  ['--cera-on-action', '--brand-on-action'],
  ['--cera-action-text', '--brand-action-text'],
  ['--cera-action-soft', '--brand-action-soft'],
  ['--cera-bg', '--brand-bg'],
  ['--cera-surface', '--brand-surface'],
  ['--cera-ink', '--brand-ink'],
  ['--cera-ink-2', '--brand-ink-2'],
  ['--cera-ink-3', '--brand-ink-3'],
  ['--cera-line', '--brand-line'],
  ['--cera-line-soft', '--brand-line-soft'],
  ['--cera-font', '--brand-font'],
  ['--cera-radius', '--brand-radius'],
  ['--cera-radius-control', '--brand-radius-control'],
  ['--cera-radius-small', '--brand-radius-small'],
  ['--cera-radius-sheet', '--brand-radius-sheet'],
]

export function appThemeStyle(theme: OrgTheme): string {
  const { light } = themeTokens(theme)
  const cera = Object.fromEntries(ceraNames.map(([name, from]) => [name, light[from] as string]))
  return [fontFaces(theme), block(':root', light), block('html[data-cera-palette]', cera)]
    .filter(Boolean)
    .join('\n')
}

export async function currentAppStyle(): Promise<string | null> {
  const { theme, stored } = await load()
  return stored ? appThemeStyle(theme) : null
}
