import type { Pool } from 'pg'
import { colmeiaTheme, type FontId, type NeutralTone, type RadiusStyle } from './index.js'

export const imageSlots = ['logo_light', 'logo_dark', 'mark'] as const
export type ImageSlot = (typeof imageSlots)[number]
export const imageTypes = ['image/png', 'image/svg+xml', 'image/webp'] as const
export type ImageType = (typeof imageTypes)[number]
export const IMAGE_LIMIT = 262144

export type StoredTheme = {
  name: string
  primary: string
  accent: string | null
  onPrimary: string | null
  neutral: NeutralTone
  font: FontId
  displayFont: FontId
  radius: RadiusStyle
  updatedAt: string
  images: Partial<Record<ImageSlot, string>>
}

type ThemeRow = {
  name: string
  primary_color: string | null
  accent_color: string | null
  on_primary_color: string | null
  neutral: NeutralTone | null
  font: FontId
  display_font: FontId
  radius: RadiusStyle
  updated_at: Date
}

export class ThemeStore {
  constructor(
    private readonly pool: Pool,
    private readonly key = 'default',
  ) {}

  async get(): Promise<StoredTheme | null> {
    const { rows } = await this.pool.query<ThemeRow>('SELECT * FROM org_themes WHERE key = $1', [this.key])
    const row = rows[0]
    if (!row) return null
    const images = await this.pool.query<{ slot: ImageSlot; updated_at: Date }>(
      'SELECT slot, updated_at FROM org_theme_images WHERE theme_key = $1',
      [this.key],
    )
    return {
      name: row.name,
      primary: row.primary_color ?? colmeiaTheme.primary,
      accent: row.primary_color ? row.accent_color : null,
      onPrimary: row.primary_color ? row.on_primary_color : null,
      neutral: row.neutral ?? colmeiaTheme.neutral,
      font: row.font,
      displayFont: row.display_font,
      radius: row.radius,
      updatedAt: row.updated_at.toISOString(),
      images: Object.fromEntries(images.rows.map((image) => [image.slot, image.updated_at.toISOString()])),
    }
  }

  async save(theme: Omit<StoredTheme, 'updatedAt' | 'images'>, by: string | null): Promise<void> {
    await this.pool.query(
      `INSERT INTO org_themes (key, name, primary_color, accent_color, neutral, font, display_font, radius, updated_by, on_primary_color, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
       ON CONFLICT (key) DO UPDATE SET name = $2, primary_color = $3, accent_color = $4, neutral = $5,
         font = $6, display_font = $7, radius = $8, updated_by = $9, on_primary_color = $10, updated_at = now()`,
      [
        this.key,
        theme.name,
        theme.primary,
        theme.accent,
        theme.neutral,
        theme.font,
        theme.displayFont,
        theme.radius,
        by,
        theme.onPrimary,
      ],
    )
  }

  async setImage(slot: ImageSlot, contentType: ImageType, bytes: Buffer): Promise<void> {
    await this.pool.query(
      `INSERT INTO org_theme_images (theme_key, slot, content_type, bytes, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (theme_key, slot) DO UPDATE SET content_type = $3, bytes = $4, updated_at = now()`,
      [this.key, slot, contentType, bytes],
    )
  }

  async removeImage(slot: ImageSlot): Promise<void> {
    await this.pool.query('DELETE FROM org_theme_images WHERE theme_key = $1 AND slot = $2', [this.key, slot])
  }

  async image(slot: ImageSlot): Promise<{ contentType: ImageType; bytes: Buffer } | null> {
    const { rows } = await this.pool.query<{ content_type: ImageType; bytes: Buffer }>(
      'SELECT content_type, bytes FROM org_theme_images WHERE theme_key = $1 AND slot = $2',
      [this.key, slot],
    )
    const row = rows[0]
    return row ? { contentType: row.content_type, bytes: row.bytes } : null
  }
}
