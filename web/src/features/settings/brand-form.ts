import type { CSSProperties } from 'react'
import { type OrgTheme, themeTokens } from '../../../../src/theme/index.js'
import type { Brand, BrandInput } from './theme-api.js'

export type BrandDraft = {
  name: string
  primary: string
  accent: string
  onPrimary: string
  neutral: Brand['neutral']
  font: Brand['font']
  displayFont: Brand['displayFont']
  radius: Brand['radius']
}

export type BrandProblems = Partial<Record<'name' | 'primary' | 'accent' | 'onPrimary', 'required' | 'hex'>>

const HEX = /^#?([0-9a-fA-F]{6})$/

export function normalizeHex(value: string): string | null {
  const match = HEX.exec(value.trim())
  return match ? `#${match[1]?.toUpperCase()}` : null
}

export function draftOf(brand: Brand): BrandDraft {
  return {
    name: brand.name,
    primary: brand.primary,
    accent: brand.accent ?? '',
    onPrimary: brand.onPrimary ?? '',
    neutral: brand.neutral,
    font: brand.font,
    displayFont: brand.displayFont,
    radius: brand.radius,
  }
}

export function brandProblems(draft: BrandDraft): BrandProblems {
  const problems: BrandProblems = {}
  if (!draft.name.trim()) problems.name = 'required'
  if (!draft.primary.trim()) problems.primary = 'required'
  else if (!normalizeHex(draft.primary)) problems.primary = 'hex'
  if (draft.accent.trim() && !normalizeHex(draft.accent)) problems.accent = 'hex'
  if (draft.onPrimary.trim() && !normalizeHex(draft.onPrimary)) problems.onPrimary = 'hex'
  return problems
}

export function inputOf(draft: BrandDraft): BrandInput | null {
  const primary = normalizeHex(draft.primary)
  if (!primary || Object.keys(brandProblems(draft)).length > 0) return null
  return {
    name: draft.name.trim(),
    primary,
    accent: draft.accent.trim() ? normalizeHex(draft.accent) : null,
    onPrimary: draft.onPrimary.trim() ? normalizeHex(draft.onPrimary) : null,
    neutral: draft.neutral,
    font: draft.font,
    displayFont: draft.displayFont,
    radius: draft.radius,
  }
}

export function sameDraft(a: BrandDraft, b: BrandDraft): boolean {
  return JSON.stringify(inputOf(a) ?? a) === JSON.stringify(inputOf(b) ?? b)
}

export type BrandPreview = {
  style: CSSProperties
  actionText: string
  adjusted: boolean
  onAction: string
  onPrimaryIgnored: boolean
}

export function previewOf(draft: BrandDraft, fallback: Brand): BrandPreview {
  const theme: OrgTheme = {
    name: draft.name.trim() || fallback.name,
    logo: fallback.logo,
    mark: fallback.mark,
    primary: normalizeHex(draft.primary) ?? fallback.primary,
    accent: normalizeHex(draft.accent),
    onPrimary: normalizeHex(draft.onPrimary),
    neutral: draft.neutral,
    font: draft.font,
    displayFont: draft.displayFont,
    radius: draft.radius,
  }
  const light = themeTokens(theme).light
  const token = (name: string) => light[name] ?? ''
  const actionText = token('--brand-action-text')
  const onAction = token('--brand-on-action')
  return {
    actionText,
    adjusted: actionText !== theme.primary,
    onAction,
    onPrimaryIgnored: theme.onPrimary !== null && onAction !== theme.onPrimary,
    style: {
      '--pv-action': token('--brand-action'),
      '--pv-on-action': token('--brand-on-action'),
      '--pv-action-text': actionText,
      '--pv-action-soft': token('--brand-action-soft'),
      '--pv-accent': token('--brand-accent'),
      '--pv-name': token('--brand-900'),
      '--pv-bg': token('--brand-bg'),
      '--pv-surface': token('--brand-surface'),
      '--pv-ink': token('--brand-ink'),
      '--pv-ink-2': token('--brand-ink-2'),
      '--pv-line': token('--brand-line'),
      '--pv-radius': token('--brand-radius-control'),
      '--pv-font': token('--brand-font'),
      '--pv-font-display': token('--brand-font-display'),
    } as CSSProperties,
  }
}
