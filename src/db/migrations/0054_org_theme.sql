CREATE TABLE org_themes (
  key text PRIMARY KEY DEFAULT 'default' CHECK (key ~ '^[a-z0-9-]{1,40}$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  primary_color text NOT NULL CHECK (primary_color ~ '^#[0-9A-F]{6}$'),
  accent_color text CHECK (accent_color ~ '^#[0-9A-F]{6}$'),
  neutral text NOT NULL CHECK (neutral IN ('cool', 'warm', 'pure')),
  font text NOT NULL,
  display_font text NOT NULL,
  radius text NOT NULL CHECK (radius IN ('sharp', 'soft', 'round')),
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE org_theme_images (
  theme_key text NOT NULL REFERENCES org_themes (key) ON DELETE CASCADE,
  slot text NOT NULL CHECK (slot IN ('logo_light', 'logo_dark', 'mark')),
  content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/svg+xml', 'image/webp')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) <= 262144),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (theme_key, slot)
);
