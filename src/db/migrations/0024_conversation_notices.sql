CREATE TABLE conversation_notices (
  recipient_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  leader_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  since timestamptz NOT NULL,
  reached boolean NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (recipient_id, leader_id, person_id, since)
);

CREATE INDEX conversation_notices_pair_idx ON conversation_notices (leader_id, person_id, since);

ALTER TABLE conversation_alerts ADD COLUMN notified_at timestamptz;

UPDATE conversation_alerts SET notified_at = seen_at WHERE seen_at IS NOT NULL;
