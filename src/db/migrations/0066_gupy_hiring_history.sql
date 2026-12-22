ALTER TABLE gupy_jobs
  ADD COLUMN description text,
  ADD COLUMN responsibilities text,
  ADD COLUMN prerequisites text,
  ADD COLUMN additional_information text,
  ADD COLUMN published_at timestamptz,
  ADD COLUMN closed_at timestamptz;

ALTER TABLE gupy_applications
  ADD COLUMN manual_candidate boolean NOT NULL DEFAULT false,
  ADD COLUMN rejection_reason text,
  ADD COLUMN rejection_notes bytea,
  ADD COLUMN search_text text;

CREATE TABLE gupy_resumes (
  candidate_gupy_id bigint PRIMARY KEY,
  application_id bigint NOT NULL REFERENCES gupy_applications (id) ON DELETE CASCADE,
  applied_at timestamptz NOT NULL,
  content bytea,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gupy_resumes_applied_idx ON gupy_resumes (applied_at);
CREATE INDEX gupy_resumes_application_idx ON gupy_resumes (application_id);
