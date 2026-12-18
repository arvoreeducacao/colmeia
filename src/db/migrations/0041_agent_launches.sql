CREATE TABLE agent_launches (
  key text PRIMARY KEY CHECK (key IN ('one_on_one_nudges', 'peer_feedback', 'weekly_checkin')),
  enabled boolean NOT NULL DEFAULT false,
  changed_by uuid REFERENCES people (id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE one_on_one_calendar (
  leader_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  met_at timestamptz,
  checked_at timestamptz NOT NULL,
  PRIMARY KEY (leader_id, person_id)
);

CREATE TABLE peer_feedbacks (
  id uuid PRIMARY KEY,
  receiver_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  giver_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  started_by uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  topic text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'asked', 'confirming', 'delivered', 'discarded', 'unreachable')),
  draft text,
  content text,
  shared_with_leader boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  asked_at timestamptz,
  delivered_at timestamptz,
  discarded_at timestamptz,
  CHECK (receiver_id <> giver_id),
  CHECK (started_by IN (receiver_id, giver_id))
);

CREATE INDEX peer_feedbacks_receiver_idx ON peer_feedbacks (receiver_id, created_at DESC);
CREATE INDEX peer_feedbacks_giver_idx ON peer_feedbacks (giver_id, created_at DESC);
CREATE INDEX peer_feedbacks_pending_idx ON peer_feedbacks (created_at) WHERE status = 'pending';
CREATE INDEX peer_feedbacks_discarded_idx ON peer_feedbacks (discarded_at)
  WHERE status = 'discarded' AND (content IS NOT NULL OR draft IS NOT NULL);

CREATE TABLE peer_feedback_suggestions (
  person_id uuid PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
  suggested_at timestamptz NOT NULL
);

CREATE TABLE checkin_surveys (
  survey_id uuid PRIMARY KEY REFERENCES pulse_surveys (id) ON DELETE CASCADE,
  week date NOT NULL UNIQUE,
  trend_read_at timestamptz
);

CREATE TABLE checkin_alerts (
  survey_id uuid NOT NULL REFERENCES pulse_surveys (id) ON DELETE CASCADE,
  group_key text NOT NULL,
  question_key text NOT NULL,
  current numeric(4, 2) NOT NULL,
  previous numeric(4, 2) NOT NULL,
  answers integer NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (survey_id, group_key)
);
