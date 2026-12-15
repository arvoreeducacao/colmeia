CREATE TABLE flow_templates (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('hiring', 'admission', 'position_change', 'time_off', 'offboarding')),
  name text NOT NULL,
  created_by uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE UNIQUE INDEX flow_templates_name_idx ON flow_templates (kind, lower(name)) WHERE archived_at IS NULL;

CREATE TABLE flow_template_versions (
  template_id uuid NOT NULL REFERENCES flow_templates (id),
  version integer NOT NULL CHECK (version > 0),
  definition jsonb NOT NULL,
  saved_by uuid REFERENCES people (id),
  saved_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid REFERENCES people (id),
  published_at timestamptz,
  PRIMARY KEY (template_id, version)
);

CREATE TABLE flow_requests (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('hiring', 'admission', 'position_change', 'time_off', 'offboarding')),
  template_id uuid REFERENCES flow_templates (id),
  template_version integer,
  subject_ref text NOT NULL,
  person_id uuid REFERENCES people (id),
  title text NOT NULL,
  request_text text NOT NULL,
  requested_by uuid REFERENCES people (id),
  source text NOT NULL CHECK (source IN ('web', 'slack', 'mcp', 'event')),
  status text NOT NULL CHECK (status IN ('planning', 'awaiting_plan_approval', 'running', 'done', 'cancelled', 'failed')),
  plan jsonb,
  anchor_date date,
  card_id text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  FOREIGN KEY (template_id, template_version) REFERENCES flow_template_versions (template_id, version)
);

CREATE UNIQUE INDEX flow_requests_open_subject_idx ON flow_requests (kind, subject_ref) WHERE closed_at IS NULL;
CREATE INDEX flow_requests_status_idx ON flow_requests (status, updated_at DESC);
CREATE INDEX flow_requests_person_idx ON flow_requests (person_id);

CREATE TABLE flow_steps (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES flow_requests (id) ON DELETE CASCADE,
  position integer NOT NULL,
  key text NOT NULL,
  definition jsonb NOT NULL,
  owner text NOT NULL CHECK (owner IN ('agent', 'people_team', 'leader', 'payroll', 'person')),
  approval text CHECK (approval IN ('people_team', 'leader', 'payroll')),
  assignee_id uuid REFERENCES people (id),
  status text NOT NULL CHECK (status IN ('pending', 'running', 'waiting', 'awaiting_approval', 'done', 'skipped', 'failed')),
  due_date date,
  runs_on date,
  wake_at timestamptz,
  note text,
  feedback text,
  output jsonb,
  attempts integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, key),
  UNIQUE (request_id, position)
);

CREATE INDEX flow_steps_wake_idx ON flow_steps (wake_at) WHERE status = 'waiting' AND wake_at IS NOT NULL;
