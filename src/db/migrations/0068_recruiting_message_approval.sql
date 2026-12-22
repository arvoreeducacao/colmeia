ALTER TABLE recruiting_openings ADD COLUMN message_approval jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE recruiting_applications ADD COLUMN feedback_due_at timestamptz;
ALTER TABLE recruiting_applications ADD COLUMN feedback_approved_by uuid REFERENCES people (id);
ALTER TABLE recruiting_applications ADD COLUMN feedback_claimed_at timestamptz;
CREATE INDEX recruiting_applications_feedback_due_idx ON recruiting_applications (feedback_due_at)
  WHERE feedback_due_at IS NOT NULL;
CREATE INDEX recruiting_applications_feedback_claimed_idx ON recruiting_applications (feedback_claimed_at)
  WHERE feedback_claimed_at IS NOT NULL;

CREATE TABLE recruiting_reply_drafts (
  id uuid PRIMARY KEY,
  application_id uuid NOT NULL UNIQUE REFERENCES recruiting_applications (id),
  stage text NOT NULL,
  body text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('continue', 'advance', 'reject')),
  reason text NOT NULL,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
