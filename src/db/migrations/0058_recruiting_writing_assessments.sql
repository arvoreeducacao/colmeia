CREATE TABLE recruiting_writing_assessments (
  id uuid PRIMARY KEY,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  case_text text NOT NULL CHECK (length(case_text) BETWEEN 1 AND 4000),
  rubric jsonb NOT NULL CHECK (jsonb_typeof(rubric) = 'array'),
  time_limit_minutes integer NOT NULL CHECK (time_limit_minutes BETWEEN 5 AND 120),
  max_chars integer NOT NULL CHECK (max_chars BETWEEN 100 AND 5000),
  check_report jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE recruiting_openings
  ADD COLUMN writing_assessment_id uuid REFERENCES recruiting_writing_assessments (id),
  ADD COLUMN agent_assessment jsonb;
