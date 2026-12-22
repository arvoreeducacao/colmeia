ALTER TABLE phishing_sends ADD COLUMN review text CHECK (review IN ('pending', 'approved'));

CREATE TABLE phishing_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  paused boolean NOT NULL,
  review boolean NOT NULL
);

CREATE TABLE phishing_events (
  id uuid PRIMARY KEY,
  at timestamptz NOT NULL,
  kind text NOT NULL,
  track_id text,
  scenario_key text,
  actor_id uuid REFERENCES people (id),
  count integer
);

CREATE INDEX phishing_events_at_idx ON phishing_events (at DESC);
