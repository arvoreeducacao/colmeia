CREATE TABLE evidence_sources (
  scope text PRIMARY KEY CHECK (scope = 'company' OR scope ~ '^leader:[0-9a-f-]{36}$'),
  sources text[] NOT NULL,
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
