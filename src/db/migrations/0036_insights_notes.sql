CREATE TABLE insights_notes (
  id uuid PRIMARY KEY,
  week date NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  findings jsonb NOT NULL
);
