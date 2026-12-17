CREATE TABLE development_plans (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  leader_id uuid REFERENCES people (id),
  source text NOT NULL CHECK (source IN ('review', 'request')),
  source_ref text,
  status text NOT NULL CHECK (status IN ('drafting', 'to_approve', 'active', 'closed')),
  draft text,
  content text,
  draft_attempts integer NOT NULL DEFAULT 0,
  drafted_at timestamptz,
  leader_notified_at timestamptz,
  approved_by uuid REFERENCES people (id),
  approved_at timestamptz,
  actions_total integer NOT NULL DEFAULT 0,
  actions_done integer NOT NULL DEFAULT 0,
  next_due_on date,
  next_check_in_on date,
  last_check_in_at timestamptz,
  closed_by uuid REFERENCES people (id),
  closed_at timestamptz,
  created_by uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX development_plans_one_open_idx ON development_plans (person_id) WHERE status <> 'closed';
CREATE INDEX development_plans_leader_idx ON development_plans (leader_id);
CREATE INDEX development_plans_drafting_idx ON development_plans (status) WHERE status = 'drafting';
