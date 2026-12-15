CREATE TABLE recruiting_trials (
  id uuid PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES recruiting_applications (id),
  stage text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sales_call', 'coding')),
  external_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('invited', 'done', 'failed', 'expired')),
  score numeric(3, 1) CHECK (score >= 0 AND score <= 10),
  result jsonb,
  invited_at timestamptz NOT NULL DEFAULT now(),
  link_sent_at timestamptz,
  expires_at timestamptz NOT NULL,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (application_id, stage)
);

CREATE INDEX recruiting_trials_waiting_idx ON recruiting_trials (invited_at) WHERE status = 'invited';
