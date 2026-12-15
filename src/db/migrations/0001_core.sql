CREATE TABLE positions (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  level text,
  track text NOT NULL CHECK (track IN ('individual', 'leadership')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE teams (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  parent_id uuid REFERENCES teams (id),
  lead_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE people (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  preferred_name text,
  work_email text NOT NULL UNIQUE,
  position_id uuid REFERENCES positions (id),
  team_id uuid REFERENCES teams (id),
  leader_id uuid REFERENCES people (id),
  status text NOT NULL CHECK (status IN ('candidate_hired', 'onboarding', 'active', 'on_leave', 'offboarded')),
  start_date date,
  end_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE teams ADD CONSTRAINT teams_lead_fk FOREIGN KEY (lead_id) REFERENCES people (id);

CREATE TABLE person_fields (
  person_id uuid NOT NULL REFERENCES people (id),
  field text NOT NULL,
  tier text NOT NULL CHECK (tier IN ('personal', 'pay', 'health', 'self_declared', 'development', 'listening')),
  key_id text NOT NULL,
  ciphertext bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, field)
);

CREATE TABLE timeline_events (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  type text NOT NULL,
  occurred_at timestamptz NOT NULL,
  source text NOT NULL,
  tier text NOT NULL,
  summary text NOT NULL,
  ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX timeline_events_person_idx ON timeline_events (person_id, occurred_at DESC);

CREATE TABLE read_audit (
  id bigserial PRIMARY KEY,
  viewer_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  field text NOT NULL,
  tier text NOT NULL,
  purpose text NOT NULL,
  allowed boolean NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX read_audit_subject_idx ON read_audit (subject_id, read_at DESC);
