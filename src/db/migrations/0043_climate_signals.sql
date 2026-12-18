ALTER TABLE agent_launches DROP CONSTRAINT agent_launches_key_check;
ALTER TABLE agent_launches ADD CONSTRAINT agent_launches_key_check
  CHECK (key IN ('one_on_one_nudges', 'peer_feedback', 'weekly_checkin', 'climate_signals'));

CREATE TABLE climate_readings (
  id uuid PRIMARY KEY,
  week date NOT NULL UNIQUE,
  groups jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
