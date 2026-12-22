CREATE TABLE listening_recipient_requests (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  requested_by uuid NOT NULL REFERENCES people (id),
  created_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'refused', 'cancelled')),
  closed_by uuid REFERENCES people (id),
  closed_at timestamptz,
  CHECK ((status = 'open') = (closed_at IS NULL)),
  CHECK ((closed_by IS NULL) = (closed_at IS NULL))
);

CREATE UNIQUE INDEX listening_recipient_requests_open_idx ON listening_recipient_requests (person_id)
  WHERE status = 'open';

CREATE TABLE listening_recipient_approvals (
  request_id uuid NOT NULL REFERENCES listening_recipient_requests (id) ON DELETE CASCADE,
  admin_id uuid NOT NULL REFERENCES people (id),
  approved_at timestamptz NOT NULL,
  PRIMARY KEY (request_id, admin_id)
);

ALTER TABLE listening_recipient_changes ADD COLUMN approved_by uuid[] NOT NULL DEFAULT '{}';
