CREATE TABLE recruiting_internal_applicants (
  application_id uuid PRIMARY KEY REFERENCES recruiting_applications (id),
  person_id uuid NOT NULL REFERENCES people (id),
  marked_by uuid REFERENCES people (id),
  reading text,
  suggestion text CHECK (suggestion IN ('advance', 'reject', 'unsure')),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recruiting_internal_applicants_person_idx ON recruiting_internal_applicants (person_id);
