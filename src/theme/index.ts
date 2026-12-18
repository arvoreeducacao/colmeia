import { AA, mix, shadeUntil, textOn } from './color.js'
import type { ImageSlot, StoredTheme, ThemeStore } from './store.js'

export const fontIds = ['figtree', 'fraunces', 'system'] as const
export type FontId = (typeof fontIds)[number]

export const neutralTones = ['cool', 'warm', 'pure'] as const
export type NeutralTone = (typeof neutralTones)[number]

export const radiusStyles = ['sharp', 'soft', 'round'] as const
export type RadiusStyle = (typeof radiusStyles)[number]

export type OrgTheme = {
  name: string
  logo: { light: string | null; dark: string | null }
  mark: string | null
  primary: string
  accent: string | null
  neutral: NeutralTone
  font: FontId
  displayFont: FontId
  radius: RadiusStyle
}

export type ThemeTokens = Record<string, string>

type Neutrals = {
  bg: string
  surface: string
  ink: string
  ink2: string
  ink3: string
  line: string
  lineSoft: string
}

const neutrals: Record<NeutralTone, { light: Neutrals; dark: Neutrals }> = {
  cool: {
    light: {
      bg: '#F3F4F7',
      surface: '#FEFEFE',
      ink: '#1B1D23',
      ink2: '#60636C',
      ink3: '#6C6F78',
      line: '#E9EBF0',
      lineSoft: '#EEF0F4',
    },
    dark: {
      bg: '#111214',
      surface: '#1A1B1E',
      ink: '#EDF0F8',
      ink2: '#A0A4AF',
      ink3: '#848893',
      line: '#26282E',
      lineSoft: '#212227',
    },
  },
  warm: {
    light: {
      bg: '#F4F4F2',
      surface: '#FEFEFC',
      ink: '#1F1D18',
      ink2: '#66635B',
      ink3: '#726F67',
      line: '#ECEBE6',
      lineSoft: '#F1F0EC',
    },
    dark: {
      bg: '#121210',
      surface: '#1C1B18',
      ink: '#F2F0E9',
      ink2: '#A8A49A',
      ink3: '#8C887E',
      line: '#2A2823',
      lineSoft: '#24221E',
    },
  },
  pure: {
    light: {
      bg: '#F4F4F4',
      surface: '#FEFEFE',
      ink: '#1D1D1D',
      ink2: '#636363',
      ink3: '#6F6F6F',
      line: '#EBEBEB',
      lineSoft: '#F0F0F0',
    },
    dark: {
      bg: '#121212',
      surface: '#1B1B1B',
      ink: '#F0F0F0',
      ink2: '#A4A4A4',
      ink3: '#888888',
      line: '#282828',
      lineSoft: '#222222',
    },
  },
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

const scaleSteps = [
  ['50', 0.08],
  ['100', 0.16],
  ['200', 0.32],
  ['300', 0.5],
  ['400', 0.72],
  ['500', 1],
  ['600', 0.86],
  ['700', 0.7],
  ['800', 0.54],
  ['900', 0.38],
] as const

function scale(prefix: string, colour: string): ThemeTokens {
  const tokens: ThemeTokens = {}
  for (const [step, weight] of scaleSteps) {
    const base = Number(step) <= 500 ? '#FFFFFF' : '#000000'
    tokens[`${prefix}-${step}`] = mix(colour, base, weight)
  }
  return tokens
}

function fontStack(id: FontId): string {
  return id === 'system' ? `system-ui, ${fallback.system}` : `${fonts[id].family}, ${fallback[id]}`
}

function modeTokens(theme: OrgTheme, mode: 'light' | 'dark'): ThemeTokens {
  const n = neutrals[theme.neutral][mode]
  const accent = theme.accent ?? theme.primary
  const action = theme.primary
  const onAction = textOn(action, neutrals[theme.neutral].light.ink)
  return {
    ...scale('--brand', theme.primary),
    ...scale('--brand-accent', accent),
    '--brand-accent': accent,
    '--brand-action': action,
    '--brand-action-hover': mix(action, mode === 'light' ? n.ink : '#FFFFFF', 0.88),
    '--brand-on-action': onAction,
    '--brand-action-text': shadeUntil(action, n.surface, AA),
    '--brand-action-soft': mix(action, n.surface, mode === 'light' ? 0.14 : 0.24),
    '--brand-bg': n.bg,
    '--brand-surface': n.surface,
    '--brand-ink': n.ink,
    '--brand-ink-2': n.ink2,
    '--brand-ink-3': n.ink3,
    '--brand-line': n.line,
    '--brand-line-soft': n.lineSoft,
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
    block(':root', light),
    `@media (prefers-color-scheme: dark) { ${block(':root:not([data-theme="light"])', dark)} }`,
    block(':root[data-theme="dark"]', dark),
  ]
    .filter(Boolean)
    .join('\n')
}

export function lightThemeStyle(theme: OrgTheme): string {
  return [fontFaces(theme), block(':root', themeTokens(theme).light)].filter(Boolean).join('\n')
}

export const arvoreTheme: OrgTheme = {
  name: 'Árvore',
  logo: { light: null, dark: null },
  mark: null,
  primary: '#45D0C1',
  accent: '#FFD23F',
  neutral: 'cool',
  font: 'figtree',
  displayFont: 'fraunces',
  radius: 'soft',
}

export const colmeiaTheme: OrgTheme = {
  name: 'Colmeia',
  logo: { light: null, dark: null },
  mark: null,
  primary: '#26326B',
  accent: null,
  neutral: 'cool',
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
    primary: stored.primary,
    accent: stored.accent,
    neutral: stored.neutral,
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
