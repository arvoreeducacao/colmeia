ALTER TABLE listening_recipient_requests ADD COLUMN kind text NOT NULL DEFAULT 'recipient'
  CHECK (kind IN ('recipient', 'recovery_holder'));

DROP INDEX listening_recipient_requests_open_idx;

CREATE UNIQUE INDEX listening_recipient_requests_open_idx ON listening_recipient_requests (kind, person_id)
  WHERE status = 'open';
