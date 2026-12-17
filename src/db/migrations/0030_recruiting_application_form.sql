ALTER TABLE recruiting_openings ADD COLUMN application_questions jsonb NOT NULL DEFAULT '[]';

ALTER TABLE recruiting_applications
  ADD COLUMN resume_file bytea,
  ADD COLUMN linkedin_url text,
  ADD COLUMN answers text;
