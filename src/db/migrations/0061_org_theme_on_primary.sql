ALTER TABLE org_themes ADD COLUMN on_primary_color text CHECK (on_primary_color ~ '^#[0-9A-F]{6}$');
