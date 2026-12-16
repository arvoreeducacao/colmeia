ALTER TABLE read_audit DROP CONSTRAINT IF EXISTS read_audit_subject_kind_check;
ALTER TABLE read_audit ADD CONSTRAINT read_audit_subject_kind_check
  CHECK (subject_kind IN ('person', 'candidate', 'survey'));

CREATE TABLE pulse_surveys (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('survey', 'pulse')),
  name text NOT NULL,
  questions jsonb NOT NULL,
  team_ids uuid[],
  opens_on date NOT NULL,
  closes_on date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
  created_by uuid NOT NULL REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  closed_at timestamptz,
  themes_at timestamptz,
  CHECK (closes_on >= opens_on)
);

CREATE INDEX pulse_surveys_open_idx ON pulse_surveys (status) WHERE status = 'open';

CREATE TABLE pulse_invites (
  id uuid PRIMARY KEY,
  survey_id uuid NOT NULL REFERENCES pulse_surveys (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id),
  team_id uuid,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'unreachable', 'asked', 'answering', 'confirming', 'answered', 'closed')),
  batch integer NOT NULL DEFAULT 0,
  follow_ups integer NOT NULL DEFAULT 0,
  draft text,
  asked_at timestamptz,
  answered_at timestamptz,
  UNIQUE (survey_id, person_id)
);

CREATE INDEX pulse_invites_survey_status_idx ON pulse_invites (survey_id, status);

CREATE TABLE pulse_answers (
  id uuid PRIMARY KEY,
  survey_id uuid NOT NULL REFERENCES pulse_surveys (id) ON DELETE CASCADE,
  team_id uuid,
  identified_person_id uuid REFERENCES people (id),
  content text NOT NULL
);

CREATE INDEX pulse_answers_survey_idx ON pulse_answers (survey_id);

CREATE TABLE pulse_themes (
  survey_id uuid NOT NULL REFERENCES pulse_surveys (id) ON DELETE CASCADE,
  group_key text NOT NULL,
  answers integer NOT NULL,
  content text NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (survey_id, group_key)
);
