CREATE TABLE listening_recipient_keys (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL UNIQUE REFERENCES people (id),
  public_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listening_key_wraps (
  id uuid PRIMARY KEY,
  key_id uuid NOT NULL REFERENCES listening_recipient_keys (id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('passkey', 'phrase')),
  credential_id text,
  prf_salt text,
  kdf jsonb NOT NULL,
  wrapped_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((mode = 'passkey') = (credential_id IS NOT NULL AND prf_salt IS NOT NULL))
);

CREATE UNIQUE INDEX listening_key_wraps_credential_idx ON listening_key_wraps (key_id, credential_id)
  WHERE credential_id IS NOT NULL;
CREATE UNIQUE INDEX listening_key_wraps_phrase_idx ON listening_key_wraps (key_id) WHERE mode = 'phrase';

CREATE TABLE listening_recovery_holder (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  person_id uuid NOT NULL REFERENCES people (id),
  set_by uuid NOT NULL REFERENCES people (id),
  set_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listening_recovery_keys (
  id uuid PRIMARY KEY,
  holder_id uuid NOT NULL REFERENCES people (id),
  public_key text NOT NULL,
  uses integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz
);

CREATE UNIQUE INDEX listening_recovery_keys_active_idx ON listening_recovery_keys ((true))
  WHERE retired_at IS NULL;

CREATE TABLE listening_recovery_requests (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  key_id uuid NOT NULL UNIQUE,
  public_key text NOT NULL,
  wrap jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE UNIQUE INDEX listening_recovery_requests_open_idx ON listening_recovery_requests (person_id)
  WHERE status = 'open';

CREATE TABLE listening_envelopes (
  subject_kind text NOT NULL CHECK (subject_kind IN ('report', 'message', 'case')),
  subject_id uuid NOT NULL,
  field text NOT NULL,
  holder_kind text NOT NULL CHECK (holder_kind IN ('recipient', 'recovery', 'reporter')),
  holder_id uuid NOT NULL,
  wrapped_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subject_kind, subject_id, field, holder_kind, holder_id)
);

CREATE INDEX listening_envelopes_holder_idx ON listening_envelopes (holder_kind, holder_id);

ALTER TABLE listening_reports ADD COLUMN reporter_public_key text;

ALTER TABLE compliance_cases
  ADD COLUMN source text,
  ADD COLUMN ciphertext text,
  ADD COLUMN participants_index text[] NOT NULL DEFAULT '{}';

ALTER TABLE read_audit DROP CONSTRAINT IF EXISTS read_audit_subject_kind_check;
ALTER TABLE read_audit ADD CONSTRAINT read_audit_subject_kind_check
  CHECK (subject_kind IN ('person', 'candidate', 'survey', 'report', 'prospect', 'case'));

CREATE VIEW listening_sealed_items AS
  SELECT 'report'::text AS kind, r.id AS subject_id, 'content'::text AS field, r.id AS report_id,
    r.excluded AS excluded, true AS reporter_reads
  FROM listening_reports r
  WHERE r.content LIKE 'e2e1.%'
  UNION ALL
  SELECT 'report', r.id, 'reporter', r.id, r.excluded, false
  FROM listening_reports r
  WHERE r.reporter LIKE 'e2e1.%'
  UNION ALL
  SELECT 'message', m.id, 'text', r.id, r.excluded, true
  FROM listening_messages m
  JOIN listening_reports r ON r.id = m.report_id
  WHERE m.content LIKE 'e2e1.%'
  UNION ALL
  SELECT 'case', c.id, 'evidence', NULL::uuid, c.participants_index, false
  FROM compliance_cases c
  WHERE c.ciphertext IS NOT NULL;
