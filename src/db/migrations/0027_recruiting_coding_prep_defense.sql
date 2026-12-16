CREATE TABLE recruiting_prep_kits (
  id text PRIMARY KEY CHECK (id = 'default'),
  kit jsonb NOT NULL,
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE recruiting_coding_sessions ADD COLUMN practice boolean NOT NULL DEFAULT false;
ALTER TABLE recruiting_coding_sessions ADD COLUMN defense text;
