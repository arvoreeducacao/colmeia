ALTER TABLE recruiting_coding_challenges ADD COLUMN traps jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE recruiting_coding_sessions ADD COLUMN decision text CHECK (decision IN ('advance', 'talk', 'reject'));
ALTER TABLE recruiting_coding_sessions ADD COLUMN decided_by uuid REFERENCES people (id);
ALTER TABLE recruiting_coding_sessions ADD COLUMN decided_at timestamptz;

CREATE TABLE recruiting_coding_reviews (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES recruiting_coding_sessions (id),
  reviewer_id uuid NOT NULL REFERENCES people (id),
  criteria jsonb NOT NULL DEFAULT '[]'::jsonb,
  traps jsonb NOT NULL DEFAULT '[]'::jsonb,
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, reviewer_id)
);
