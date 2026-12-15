ALTER TABLE recruiting_openings ADD COLUMN setup_draft jsonb;
ALTER TABLE recruiting_openings ADD COLUMN assessment_check jsonb;

ALTER TABLE recruiting_applications ADD COLUMN taken_over_by uuid REFERENCES people (id);
ALTER TABLE recruiting_applications ADD COLUMN taken_over_at timestamptz;
ALTER TABLE recruiting_applications ADD CONSTRAINT recruiting_applications_takeover_check
  CHECK ((taken_over_by IS NULL) = (taken_over_at IS NULL));

ALTER TABLE recruiting_messages ADD COLUMN sent_by uuid REFERENCES people (id);
ALTER TABLE recruiting_messages ADD CONSTRAINT recruiting_messages_sent_by_check
  CHECK (sent_by IS NULL OR direction = 'outbound');

CREATE TABLE recruiting_guidance (
  scope text PRIMARY KEY CHECK (scope = 'company' OR scope LIKE 'opening:%'),
  body text NOT NULL,
  updated_by uuid NOT NULL REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE flow_slack_threads (
  subject_ref text PRIMARY KEY,
  channel text NOT NULL,
  thread_ts text NOT NULL,
  slack_user text NOT NULL,
  person_id uuid NOT NULL REFERENCES people (id),
  notified_status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, thread_ts)
);
