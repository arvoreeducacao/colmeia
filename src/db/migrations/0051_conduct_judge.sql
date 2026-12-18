ALTER TABLE conversations ADD COLUMN conduct_judge_version integer;

ALTER TABLE conversation_alerts
  ADD COLUMN case_id uuid REFERENCES compliance_cases (id) ON DELETE SET NULL,
  ADD COLUMN detail text;

ALTER TABLE compliance_cases
  ADD COLUMN findings_ciphertext text,
  ADD COLUMN discarded_at timestamptz;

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
  WHERE c.findings_ciphertext IS NOT NULL AND c.discarded_at IS NULL;
