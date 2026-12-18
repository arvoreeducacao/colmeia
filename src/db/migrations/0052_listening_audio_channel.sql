CREATE TABLE listening_channel_key (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  id uuid NOT NULL UNIQUE,
  public_key text NOT NULL,
  ciphertext text NOT NULL,
  created_by uuid NOT NULL REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE compliance_audio (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL UNIQUE REFERENCES compliance_cases (id) ON DELETE CASCADE,
  channel_key_id uuid NOT NULL,
  object_key text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  sha256 text NOT NULL,
  content_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

ALTER TABLE listening_envelopes DROP CONSTRAINT IF EXISTS listening_envelopes_subject_kind_check;
ALTER TABLE listening_envelopes ADD CONSTRAINT listening_envelopes_subject_kind_check
  CHECK (subject_kind IN ('report', 'message', 'case', 'channel', 'audio'));
ALTER TABLE listening_envelopes DROP CONSTRAINT IF EXISTS listening_envelopes_holder_kind_check;
ALTER TABLE listening_envelopes ADD CONSTRAINT listening_envelopes_holder_kind_check
  CHECK (holder_kind IN ('recipient', 'recovery', 'reporter', 'channel'));

CREATE OR REPLACE VIEW listening_sealed_items AS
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
  WHERE c.ciphertext IS NOT NULL AND c.discarded_at IS NULL
  UNION ALL
  SELECT 'case', c.id, 'findings', NULL::uuid, c.participants_index, false
  FROM compliance_cases c
  WHERE c.findings_ciphertext IS NOT NULL AND c.discarded_at IS NULL
  UNION ALL
  SELECT 'channel', k.id, 'private', NULL::uuid, '{}'::text[], false
  FROM listening_channel_key k
  UNION ALL
  SELECT 'audio', a.id, 'content', NULL::uuid, c.participants_index, false
  FROM compliance_audio a
  JOIN compliance_cases c ON c.id = a.case_id
  WHERE a.status = 'ready' AND c.discarded_at IS NULL;
