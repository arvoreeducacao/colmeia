CREATE TABLE compliance_cases (
  id uuid PRIMARY KEY,
  dedupe_key text NOT NULL UNIQUE,
  opened_on date NOT NULL,
  object_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
