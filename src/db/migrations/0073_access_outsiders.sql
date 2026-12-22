CREATE TABLE access_outsiders (
  email text PRIMARY KEY,
  marked_by uuid NOT NULL REFERENCES people (id),
  marked_at timestamptz NOT NULL
);
