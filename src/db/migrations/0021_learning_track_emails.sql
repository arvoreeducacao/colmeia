ALTER TABLE phishing_campaigns ADD COLUMN track_id text;

CREATE INDEX phishing_campaigns_track_idx ON phishing_campaigns (track_id, created_at);

ALTER TABLE phishing_sends
  ADD COLUMN step_id text,
  ADD COLUMN round integer CHECK (round >= 1),
  ADD COLUMN kind text NOT NULL DEFAULT 'bait' CHECK (kind IN ('bait', 'plain')),
  ALTER COLUMN scenario_key DROP NOT NULL,
  ADD CONSTRAINT phishing_sends_bait_scenario CHECK (kind = 'plain' OR scenario_key IS NOT NULL);

CREATE UNIQUE INDEX phishing_sends_step_once_idx ON phishing_sends (campaign_id, round, step_id, person_id)
  WHERE step_id IS NOT NULL;
