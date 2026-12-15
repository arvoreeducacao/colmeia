CREATE TABLE agent_actions (
  id uuid PRIMARY KEY,
  agent text NOT NULL,
  action text NOT NULL,
  subject_ref text NOT NULL,
  input jsonb NOT NULL,
  output jsonb,
  error text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX agent_actions_subject_idx ON agent_actions (subject_ref, occurred_at DESC);

CREATE TABLE flow_approvals (
  id uuid PRIMARY KEY,
  flow text NOT NULL,
  point text NOT NULL,
  subject_ref text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason text,
  decided_by uuid NOT NULL REFERENCES people (id),
  decided_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX flow_approvals_subject_idx ON flow_approvals (subject_ref, decided_at DESC);

CREATE TABLE flow_lessons (
  id uuid PRIMARY KEY,
  flow text NOT NULL,
  step text NOT NULL,
  scope_ref text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('rejection', 'correction', 'instruction')),
  lesson text NOT NULL,
  author_id uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX flow_lessons_scope_idx ON flow_lessons (flow, step, scope_ref, created_at DESC);

CREATE TABLE recruiting_past_descriptions (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  team_name text,
  description text NOT NULL,
  source text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recruiting_openings (
  id uuid PRIMARY KEY,
  slug text UNIQUE,
  status text NOT NULL CHECK (status IN ('intake', 'awaiting_approval', 'changes_requested', 'open', 'closed')),
  title text NOT NULL,
  team_id uuid REFERENCES teams (id),
  team_name text,
  hiring_manager_id uuid NOT NULL REFERENCES people (id),
  requested_by uuid NOT NULL REFERENCES people (id),
  people_partner_id uuid REFERENCES people (id),
  previous_opening_id uuid REFERENCES recruiting_openings (id),
  request_text text NOT NULL,
  intake jsonb NOT NULL DEFAULT '{}'::jsonb,
  draft jsonb,
  stages jsonb NOT NULL,
  flow_template text NOT NULL,
  flow_version integer NOT NULL,
  headcount integer NOT NULL DEFAULT 1 CHECK (headcount > 0),
  published_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_openings_status_idx ON recruiting_openings (status, published_at DESC);

CREATE TABLE recruiting_candidates (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  phone text,
  city text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recruiting_applications (
  id uuid PRIMARY KEY,
  opening_id uuid NOT NULL REFERENCES recruiting_openings (id),
  candidate_id uuid NOT NULL REFERENCES recruiting_candidates (id),
  source text NOT NULL,
  resume_text text NOT NULL,
  assessment_answer text NOT NULL,
  stage text NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'rejected', 'hired', 'withdrawn')),
  screened_at timestamptz,
  score numeric(3, 1) CHECK (score >= 0 AND score <= 10),
  screening jsonb,
  rejected_at timestamptz,
  rejected_stage text,
  rejection_reason text,
  rejected_by uuid REFERENCES people (id),
  feedback text,
  feedback_status text CHECK (feedback_status IN ('pending', 'sent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (opening_id, candidate_id)
);

CREATE INDEX recruiting_applications_opening_idx ON recruiting_applications (opening_id, status, stage);
CREATE INDEX recruiting_applications_pending_idx ON recruiting_applications (created_at) WHERE screened_at IS NULL;

CREATE TABLE recruiting_application_events (
  id uuid PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES recruiting_applications (id),
  type text NOT NULL,
  actor_id uuid REFERENCES people (id),
  summary text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_application_events_idx ON recruiting_application_events (application_id, occurred_at);

CREATE TABLE recruiting_messages (
  id uuid PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES recruiting_applications (id),
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  direction text NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  body text NOT NULL,
  external_id text,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_messages_application_idx ON recruiting_messages (application_id, sent_at);

CREATE TABLE recruiting_interviews (
  id uuid PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES recruiting_applications (id),
  stage text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  interviewer_ids uuid[] NOT NULL,
  calendar_event_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('scheduled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_interviews_application_idx ON recruiting_interviews (application_id, starts_at);
