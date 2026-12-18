ALTER TABLE agent_launches DROP CONSTRAINT agent_launches_key_check;
ALTER TABLE agent_launches ADD CONSTRAINT agent_launches_key_check
  CHECK (key IN ('one_on_one_nudges', 'peer_feedback', 'weekly_checkin', 'climate_signals', 'slack_direct_climate'));

CREATE TABLE climate_slack_excluded_channels (
  channel_id text PRIMARY KEY,
  name text NOT NULL,
  added_by uuid REFERENCES people (id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE slack_climate_notices (
  person_id uuid PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
  sent_at timestamptz NOT NULL DEFAULT now()
);
