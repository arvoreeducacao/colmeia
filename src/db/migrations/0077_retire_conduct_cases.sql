DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM compliance_cases)
    OR EXISTS (SELECT 1 FROM compliance_audio)
    OR EXISTS (SELECT 1 FROM conduct_findings)
    OR EXISTS (SELECT 1 FROM listening_envelopes WHERE subject_kind IN ('case', 'audio'))
  THEN
    RAISE EXCEPTION 'the conduct case tables are not empty, so they stay';
  END IF;
END $$;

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
  WHERE m.content LIKE 'e2e1.%';

DROP TABLE conduct_findings;
DROP TABLE compliance_audio;
DROP TABLE compliance_cases;
