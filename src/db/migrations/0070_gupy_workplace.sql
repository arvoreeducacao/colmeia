ALTER TABLE gupy_jobs
  ADD COLUMN workplace_type text,
  ADD COLUMN last_frozen_at timestamptz;
