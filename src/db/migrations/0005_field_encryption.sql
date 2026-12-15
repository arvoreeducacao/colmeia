ALTER TABLE read_audit ALTER COLUMN viewer_id DROP NOT NULL;
ALTER TABLE read_audit ADD COLUMN agent text;
ALTER TABLE read_audit ADD COLUMN subject_kind text NOT NULL DEFAULT 'person'
  CHECK (subject_kind IN ('person', 'candidate'));
ALTER TABLE read_audit ADD CONSTRAINT read_audit_reader_check CHECK ((viewer_id IS NULL) <> (agent IS NULL));

DROP INDEX read_audit_subject_idx;
CREATE INDEX read_audit_subject_idx ON read_audit (subject_kind, subject_id, read_at DESC);

CREATE TABLE security_keys (
  name text PRIMARY KEY,
  tier text NOT NULL CHECK (tier IN ('personal', 'pay', 'health', 'self_declared', 'development', 'listening')),
  sealed bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE recruiting_candidates ADD COLUMN email_index text;
ALTER TABLE recruiting_candidates ADD COLUMN phone_index text;
ALTER TABLE recruiting_candidates DROP CONSTRAINT recruiting_candidates_email_key;
CREATE UNIQUE INDEX recruiting_candidates_email_index_idx ON recruiting_candidates (email_index);
CREATE INDEX recruiting_candidates_phone_index_idx ON recruiting_candidates (phone_index);
