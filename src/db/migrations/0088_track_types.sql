CREATE TABLE learning_track_types (
  id text PRIMARY KEY,
  name text NOT NULL,
  created_by uuid REFERENCES people (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX learning_track_types_name_idx ON learning_track_types (lower(name));
