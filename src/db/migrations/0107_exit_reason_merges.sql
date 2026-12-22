CREATE TABLE exit_reason_merges (
  key text PRIMARY KEY,
  reason_id uuid NOT NULL REFERENCES exit_reasons (id) ON DELETE CASCADE,
  merged_by uuid REFERENCES people (id) ON DELETE SET NULL,
  merged_at timestamptz NOT NULL DEFAULT now()
);
