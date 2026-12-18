import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { isPeopleTeam } from '../flows/policy.js'
import { contrast } from './color.js'
import {
  colmeiaTheme,
  currentTheme,
  fontIds,
  forgetTheme,
  fromStored,
  neutralTones,
  type OrgTheme,
  radiusStyles,
  themeTokens,
} from './index.js'
import { IMAGE_LIMIT, type ImageSlot, imageSlots, imageTypes, type ThemeStore } from './store.js'

const hex = z
  .string()
  .regex(/^#?[0-9a-fA-F]{6}$/)
  .transform((value) => `#${value.replace('#', '').toUpperCase()}`)

export const themeInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  primary: hex,
  accent: hex.nullable(),
  onPrimary: hex.nullable().default(null),
  neutral: z.enum(neutralTones),
  font: z.enum(fontIds),
  displayFont: z.enum(fontIds),
  radius: z.enum(radiusStyles),
})

function slotOf(c: Context): ImageSlot | null {
  const slot = c.req.param('slot')
  return imageSlots.find((s) => s === slot) ?? null
}

function looksLike(contentType: string, bytes: Buffer): boolean {
  if (contentType === 'image/png')
    return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  if (contentType === 'image/webp')
    return (
      bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
      bytes.subarray(8, 12).toString('latin1') === 'WEBP'
    )
  const head = bytes.subarray(0, 1024).toString('utf8')
  return /<svg[\s>]/i.test(head)
}

export function themeView(theme: OrgTheme, stored: boolean) {
  const { light } = themeTokens(theme)
  const surface = light['--brand-surface'] as string
  return {
    theme,
    stored,
    contrast: {
      primaryOnSurface: Math.round(contrast(theme.primary, surface) * 10) / 10,
      actionText: light['--brand-action-text'],
      onAction: light['--brand-on-action'],
      onPrimaryUsed: theme.onPrimary !== null && light['--brand-on-action'] === theme.onPrimary,
      adjusted: light['--brand-action-text'] !== theme.primary,
    },
    choices: { fonts: fontIds, neutrals: neutralTones, radii: radiusStyles },
  }
}

export function createThemeApi(store: ThemeStore): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  const tooLarge = (c: Context) => c.json({ error: 'too_large' }, 413)

  app.get('/', async (c) => {
    const stored = await store.get()
    return c.json(themeView(stored ? fromStored(stored) : colmeiaTheme, stored !== null))
  })

  app.put('/', async (c) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    const parsed = themeInputSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400)
    await store.save(parsed.data, c.get('viewer').personId)
    forgetTheme()
    const stored = await store.get()
    return c.json(themeView(stored ? fromStored(stored) : colmeiaTheme, true))
  })

  app.put('/images/:slot', bodyLimit({ maxSize: IMAGE_LIMIT, onError: tooLarge }), async (c) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    const slot = slotOf(c)
    if (!slot) return c.json({ error: 'not_found' }, 404)
    const contentType = imageTypes.find(
      (t) => t === (c.req.header('content-type') ?? '').split(';')[0]?.trim(),
    )
    if (!contentType) return c.json({ error: 'unsupported_type' }, 415)
    const bytes = Buffer.from(await c.req.arrayBuffer())
    if (bytes.length === 0 || !looksLike(contentType, bytes)) return c.json({ error: 'invalid_image' }, 400)
    if (!(await store.get())) {
      const { name, primary, accent, onPrimary, neutral, font, displayFont, radius } = colmeiaTheme
      await store.save(
        { name, primary, accent, onPrimary, neutral, font, displayFont, radius },
        c.get('viewer').personId,
      )
    }
    await store.setImage(slot, contentType, bytes)
    forgetTheme()
    return c.json(themeView(await currentTheme(), true))
  })

  app.delete('/images/:slot', async (c) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    const slot = slotOf(c)
    if (!slot) return c.json({ error: 'not_found' }, 404)
    await store.removeImage(slot)
    forgetTheme()
    return c.json(themeView(await currentTheme(), (await store.get()) !== null))
  })

  return app
}

export function createPublicThemeRoutes(store: ThemeStore): Hono {
  const app = new Hono()

  app.get('/', async (c) => {
    c.header('cache-control', 'public, max-age=60')
    const theme = await currentTheme()
    return c.json({ name: theme.name, logo: theme.logo, mark: theme.mark })
  })

  app.get('/images/:slot', async (c) => {
    const slot = slotOf(c)
    const image = slot ? await store.image(slot) : null
    if (!image) return c.json({ error: 'not_found' }, 404)
    c.header('content-type', image.contentType)
    c.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    c.header('x-content-type-options', 'nosniff')
    c.header('cache-control', 'public, max-age=31536000, immutable')
    return c.body(new Uint8Array(image.bytes))
  })

  return app
}
