import { z } from 'zod'

export const pageKeys = ['careers', 'opening', 'feedback', 'offer', 'invite'] as const
export const pageKeySchema = z.enum(pageKeys)
export type PageKey = z.infer<typeof pageKeySchema>

export type PageKind = 'public' | 'message'
export const pageKinds: Record<PageKey, PageKind> = {
  careers: 'public',
  opening: 'public',
  feedback: 'message',
  offer: 'message',
  invite: 'message',
}

export const maxHtmlLength = 200_000
export const maxCssLength = 100_000

export const pageSourceSchema = z.object({
  html: z.string().max(maxHtmlLength),
  css: z.string().max(maxCssLength),
})
export type PageSource = z.infer<typeof pageSourceSchema>

export const cleanupCodes = [
  'script',
  'frame',
  'form',
  'embed',
  'inline_style',
  'event_handler',
  'unsafe_url',
  'unescaped_value',
  'partial',
  'css_import',
  'css_unsafe',
] as const
export type CleanupCode = (typeof cleanupCodes)[number]

export type CleanSource = PageSource & { removed: CleanupCode[] }

export type PageVersion = PageSource & {
  page: PageKey
  number: number
  createdBy: string
  createdAt: string
}

export type PageState = {
  page: PageKey
  publishedVersion: number | null
  publishedBy: string | null
  publishedAt: string | null
  latestVersion: number | null
  updatedAt: string | null
}
