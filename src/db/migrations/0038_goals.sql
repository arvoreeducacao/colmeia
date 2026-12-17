CREATE TABLE goal_cycles (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL CHECK (status IN ('open', 'closed')),
  update_every_days integer NOT NULL DEFAULT 14 CHECK (update_every_days BETWEEN 7 AND 60),
  opened_by uuid REFERENCES people (id),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_by uuid REFERENCES people (id),
  closed_at timestamptz,
  CHECK (ends_on > starts_on)
);

CREATE UNIQUE INDEX goal_cycles_one_open_idx ON goal_cycles ((true)) WHERE status = 'open';

CREATE TABLE goals (
  id uuid PRIMARY KEY,
  cycle_id uuid NOT NULL REFERENCES goal_cycles (id),
  team_id uuid REFERENCES teams (id),
  person_id uuid REFERENCES people (id),
  owner_id uuid NOT NULL REFERENCES people (id),
  approver_id uuid REFERENCES people (id),
  status text NOT NULL CHECK (status IN ('drafting', 'to_approve', 'active', 'done', 'dropped')),
  title text NOT NULL DEFAULT '',
  measure text NOT NULL DEFAULT '',
  why text NOT NULL DEFAULT '',
  evidence jsonb NOT NULL DEFAULT '[]',
  written jsonb,
  development_plan_id uuid REFERENCES development_plans (id),
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  confidence text CHECK (confidence IN ('on_track', 'at_risk', 'off_track')),
  note text,
  draft_attempts integer NOT NULL DEFAULT 0,
  drafted_at timestamptz,
  leader_notified_at timestamptz,
  next_update_on date,
  asked_at timestamptz,
  missed_updates integer NOT NULL DEFAULT 0,
  last_update_at timestamptz,
  approved_by uuid REFERENCES people (id),
  approved_at timestamptz,
  created_by uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((team_id IS NULL) <> (person_id IS NULL))
);

CREATE INDEX goals_cycle_idx ON goals (cycle_id);
CREATE INDEX goals_owner_idx ON goals (owner_id);
CREATE INDEX goals_person_idx ON goals (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX goals_drafting_idx ON goals (status) WHERE status = 'drafting';

CREATE TABLE goal_updates (
  id uuid PRIMARY KEY,
  goal_id uuid NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  author_id uuid REFERENCES people (id),
  progress integer NOT NULL CHECK (progress BETWEEN 0 AND 100),
  confidence text NOT NULL CHECK (confidence IN ('on_track', 'at_risk', 'off_track')),
  comment text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX goal_updates_goal_idx ON goal_updates (goal_id, created_at DESC);

CREATE TABLE goal_alerts (
  id uuid PRIMARY KEY,
  goal_id uuid NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  leader_id uuid NOT NULL REFERENCES people (id),
  reason text NOT NULL CHECK (reason IN ('behind', 'owner_flagged', 'silent')),
  message text NOT NULL,
  status text NOT NULL CHECK (status IN ('proposed', 'approved', 'dismissed')),
  sent boolean NOT NULL DEFAULT false,
  decided_by uuid REFERENCES people (id),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX goal_alerts_one_proposed_idx ON goal_alerts (goal_id) WHERE status = 'proposed';
