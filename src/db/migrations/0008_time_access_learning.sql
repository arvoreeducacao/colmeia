CREATE TABLE time_punches (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  source text NOT NULL,
  external_id text NOT NULL,
  month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  key_id text NOT NULL,
  sealed_at bytea NOT NULL,
  UNIQUE (source, external_id)
);

CREATE INDEX time_punches_person_month_idx ON time_punches (person_id, month);

CREATE TABLE time_leaves (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  start_date date NOT NULL,
  end_date date,
  key_id text,
  sealed_reason bytea,
  source text NOT NULL,
  external_id text NOT NULL,
  UNIQUE (source, external_id),
  CHECK ((key_id IS NULL) = (sealed_reason IS NULL))
);

CREATE INDEX time_leaves_person_idx ON time_leaves (person_id, start_date);

CREATE TABLE time_sync_cursors (
  name text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE time_off_requests (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  kind text NOT NULL CHECK (kind IN ('vacation', 'day_off')),
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  requested_start_date date NOT NULL,
  requested_end_date date NOT NULL,
  requested_by uuid NOT NULL REFERENCES people (id),
  requested_at timestamptz NOT NULL,
  decided_by uuid REFERENCES people (id),
  decided_at timestamptz,
  CHECK (start_date <= end_date)
);

CREATE INDEX time_off_requests_person_idx ON time_off_requests (person_id, start_date);
CREATE INDEX time_off_requests_approved_idx ON time_off_requests (start_date, end_date) WHERE status = 'approved';

CREATE TABLE time_off_team_minimums (
  team_id uuid PRIMARY KEY REFERENCES teams (id),
  minimum integer NOT NULL CHECK (minimum >= 0)
);

CREATE TABLE access_systems (
  id text PRIMARY KEY,
  name text NOT NULL,
  icon text
);

CREATE TABLE access_packages (
  position_id uuid PRIMARY KEY REFERENCES positions (id)
);

CREATE TABLE access_package_items (
  position_id uuid NOT NULL REFERENCES access_packages (position_id) ON DELETE CASCADE,
  sort_order integer NOT NULL,
  system_id text NOT NULL REFERENCES access_systems (id),
  scope text,
  PRIMARY KEY (position_id, sort_order)
);

CREATE TABLE access_grants (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  system_id text NOT NULL REFERENCES access_systems (id),
  scope text,
  source text NOT NULL CHECK (source IN ('package', 'manual')),
  position_id uuid REFERENCES positions (id),
  status text NOT NULL CHECK (status IN ('active', 'revoked')),
  granted_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE INDEX access_grants_person_idx ON access_grants (person_id);

CREATE TABLE access_tasks (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  system_id text NOT NULL REFERENCES access_systems (id),
  action text NOT NULL CHECK (action IN ('grant', 'revoke')),
  reason text NOT NULL CHECK (reason IN ('joined', 'position_changed', 'package_changed', 'offboarded', 'requested')),
  scope text,
  from_position_id uuid REFERENCES positions (id),
  status text NOT NULL CHECK (status IN ('open', 'done', 'dismissed')),
  created_at timestamptz NOT NULL,
  closed_at timestamptz,
  closed_by uuid REFERENCES people (id)
);

CREATE INDEX access_tasks_person_idx ON access_tasks (person_id, status);
CREATE INDEX access_tasks_open_idx ON access_tasks (created_at) WHERE status = 'open';

CREATE TABLE learning_tracks (
  id text PRIMARY KEY,
  content jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE learning_lesson_completions (
  person_id uuid NOT NULL REFERENCES people (id),
  track_id text NOT NULL,
  lesson_id text NOT NULL,
  completed_at timestamptz NOT NULL,
  PRIMARY KEY (person_id, track_id, lesson_id)
);

CREATE TABLE learning_track_completions (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  track_id text NOT NULL,
  completed_at timestamptz NOT NULL,
  UNIQUE (person_id, track_id)
);

CREATE INDEX learning_track_completions_track_idx ON learning_track_completions (track_id);

CREATE TABLE phishing_campaigns (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  scenario_keys text[] NOT NULL,
  audience jsonb NOT NULL,
  plan jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('draft', 'running', 'paused', 'finished')),
  created_by uuid NOT NULL REFERENCES people (id),
  created_at timestamptz NOT NULL,
  started_by uuid REFERENCES people (id),
  started_at timestamptz,
  round integer NOT NULL CHECK (round >= 0),
  next_round_at timestamptz
);

CREATE TABLE phishing_sends (
  id uuid PRIMARY KEY,
  campaign_id uuid REFERENCES phishing_campaigns (id),
  person_id uuid NOT NULL REFERENCES people (id),
  scenario_key text NOT NULL,
  token text NOT NULL UNIQUE,
  scheduled_for timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('scheduled', 'sent', 'failed', 'canceled')),
  sent_at timestamptz,
  test boolean NOT NULL
);

CREATE INDEX phishing_sends_campaign_idx ON phishing_sends (campaign_id);
CREATE INDEX phishing_sends_person_idx ON phishing_sends (person_id);

CREATE TABLE phishing_outcomes (
  send_id uuid NOT NULL REFERENCES phishing_sends (id),
  kind text NOT NULL CHECK (kind IN ('clicked', 'submitted', 'reported')),
  at timestamptz NOT NULL,
  PRIMARY KEY (send_id, kind)
);
