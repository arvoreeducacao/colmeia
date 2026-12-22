CREATE TABLE probation_question_drafts (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  person text[] NOT NULL,
  leader text[] NOT NULL,
  approved_at timestamptz,
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
