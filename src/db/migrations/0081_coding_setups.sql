CREATE TABLE recruiting_coding_setups (
  trial_id uuid PRIMARY KEY REFERENCES recruiting_trials (id),
  setup text NOT NULL,
  installed jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
