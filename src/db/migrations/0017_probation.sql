CREATE TABLE probation_periods (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  start_date date NOT NULL,
  application_id uuid,
  partner_id uuid REFERENCES people (id),
  source text NOT NULL CHECK (source IN ('admission', 'people_team')),
  started_by uuid REFERENCES people (id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'confirmed', 'ended', 'cancelled')),
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE UNIQUE INDEX probation_periods_open_person_idx ON probation_periods (person_id) WHERE status = 'open';

CREATE TABLE probation_checkpoints (
  id uuid PRIMARY KEY,
  period_id uuid NOT NULL REFERENCES probation_periods (id) ON DELETE CASCADE,
  day integer NOT NULL CHECK (day BETWEEN 1 AND 365),
  ask_on date NOT NULL,
  read_on date NOT NULL,
  due_on date NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'asking', 'ready', 'decided', 'missed', 'closed')),
  reading text,
  read_at timestamptz,
  read_attempts integer NOT NULL DEFAULT 0,
  decision text CHECK (decision IN ('continue', 'end')),
  decision_note text,
  decided_by uuid REFERENCES people (id),
  decided_at timestamptz,
  called_at timestamptz,
  overdue_called_at timestamptz,
  UNIQUE (period_id, day)
);

CREATE INDEX probation_checkpoints_open_idx ON probation_checkpoints (status)
  WHERE status IN ('scheduled', 'asking', 'ready');

CREATE TABLE probation_checkins (
  id uuid PRIMARY KEY,
  checkpoint_id uuid NOT NULL REFERENCES probation_checkpoints (id) ON DELETE CASCADE,
  respondent text NOT NULL CHECK (respondent IN ('person', 'leader')),
  respondent_id uuid NOT NULL REFERENCES people (id),
  asked_at timestamptz,
  answer text,
  answered_at timestamptz,
  UNIQUE (checkpoint_id, respondent)
);
