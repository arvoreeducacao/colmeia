import { z } from 'zod'
import { fontIds, neutralTones, radiusStyles } from '../../../../src/theme/index.js'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'

export const themeApi = '/api/theme'

export const imageSlots = ['logo_light', 'logo_dark', 'mark'] as const
export type ImageSlot = (typeof imageSlots)[number]
export const imageAccept = 'image/png,image/svg+xml,image/webp'
export const imageLimit = 262144

const hexSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/)

export const brandSchema = z.object({
  name: z.string(),
  logo: z.object({ light: z.string().nullable(), dark: z.string().nullable() }),
  mark: z.string().nullable(),
  primary: hexSchema,
  accent: hexSchema.nullable(),
  onPrimary: hexSchema.nullable().default(null),
  neutral: z.enum(neutralTones),
  font: z.enum(fontIds),
  displayFont: z.enum(fontIds),
  radius: z.enum(radiusStyles),
})
export type Brand = z.infer<typeof brandSchema>

export const brandViewSchema = z.object({
  theme: brandSchema,
  stored: z.boolean(),
  contrast: z.object({
    primaryOnSurface: z.number(),
    actionText: z.string(),
    adjusted: z.boolean(),
  }),
})
export type BrandView = z.infer<typeof brandViewSchema>

export type BrandInput = Pick<
  Brand,
  'name' | 'primary' | 'accent' | 'onPrimary' | 'neutral' | 'font' | 'displayFont' | 'radius'
>

export const exampleBrand = (): BrandView => ({
  theme: {
    name: 'Colmeia',
    logo: { light: null, dark: null },
    mark: null,
    primary: '#26326B',
    accent: null,
    onPrimary: null,
    neutral: 'cool',
    font: 'figtree',
    displayFont: 'figtree',
    radius: 'soft',
  },
  stored: false,
  contrast: { primaryOnSurface: 12.4, actionText: '#26326B', adjusted: false },
})

const dev = import.meta.env.DEV

export function loadBrand(signal: AbortSignal): Promise<BrandView> {
  return fetchJsonOr(themeApi, brandViewSchema, { signal, fallback: dev ? exampleBrand : undefined })
}

export function saveBrand(input: BrandInput, fetcher: typeof fetch = fetch): Promise<BrandView> {
  return fetchJson(
    themeApi,
    brandViewSchema,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
    fetcher,
  )
}

export function uploadBrandImage(
  slot: ImageSlot,
  file: File,
  fetcher: typeof fetch = fetch,
): Promise<BrandView> {
  return fetchJson(
    `${themeApi}/images/${slot}`,
    brandViewSchema,
    { method: 'PUT', headers: { 'content-type': file.type }, body: file },
    fetcher,
  )
}

export function removeBrandImage(slot: ImageSlot, fetcher: typeof fetch = fetch): Promise<BrandView> {
  return fetchJson(`${themeApi}/images/${slot}`, brandViewSchema, { method: 'DELETE' }, fetcher)
}
