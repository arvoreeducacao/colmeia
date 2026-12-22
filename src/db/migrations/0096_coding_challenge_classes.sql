ALTER TABLE recruiting_coding_challenges
  ADD COLUMN area text,
  ADD COLUMN level text CHECK (level IN ('junior', 'mid', 'senior')),
  ADD COLUMN kind text NOT NULL DEFAULT 'code' CHECK (kind IN ('code', 'screen'));
