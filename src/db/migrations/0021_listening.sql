ALTER TABLE read_audit DROP CONSTRAINT IF EXISTS read_audit_subject_kind_check;
ALTER TABLE read_audit ADD CONSTRAINT read_audit_subject_kind_check
  CHECK (subject_kind IN ('person', 'candidate', 'survey', 'report'));

CREATE TABLE listening_reports (
  id uuid PRIMARY KEY,
  protocol text NOT NULL UNIQUE,
  access_hash text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('slack', 'web')),
  identified boolean NOT NULL,
  reporter text,
  content text NOT NULL,
  excluded text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'in_review', 'closed')),
  received_on date NOT NULL,
  closed_at timestamptz,
  CHECK (identified = (reporter IS NOT NULL))
);

CREATE TABLE listening_messages (
  id uuid PRIMARY KEY,
  report_id uuid NOT NULL REFERENCES listening_reports (id) ON DELETE CASCADE,
  author text NOT NULL CHECK (author IN ('reporter', 'recipient')),
  author_id uuid REFERENCES people (id),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((author = 'recipient') = (author_id IS NOT NULL))
);

CREATE INDEX listening_messages_report_idx ON listening_messages (report_id, created_at);

CREATE TABLE listening_intakes (
  id uuid PRIMARY KEY,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listening_recipient_changes (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  change text NOT NULL CHECK (change IN ('added', 'removed')),
  changed_by uuid NOT NULL REFERENCES people (id),
  changed_at timestamptz NOT NULL DEFAULT now()
);
