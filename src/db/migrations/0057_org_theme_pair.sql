ALTER TABLE org_themes
  ADD COLUMN pair text NOT NULL DEFAULT 'indigo'
    CHECK (pair IN ('honey', 'indigo', 'grape', 'wine', 'petrol', 'cocoa', 'graphite', 'orange', 'sky', 'lime', 'rose')),
  ALTER COLUMN primary_color DROP NOT NULL,
  ALTER COLUMN neutral DROP NOT NULL;
