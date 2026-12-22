CREATE TABLE learning_security_questions (
  id uuid PRIMARY KEY,
  question text NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('safe', 'suspicious', 'likely_scam')),
  asked_at timestamptz NOT NULL
);

CREATE INDEX learning_security_questions_asked_idx ON learning_security_questions (asked_at DESC);

ALTER TABLE read_audit DROP CONSTRAINT IF EXISTS read_audit_subject_kind_check;
ALTER TABLE read_audit ADD CONSTRAINT read_audit_subject_kind_check
  CHECK (subject_kind IN ('person', 'candidate', 'survey', 'report', 'prospect', 'case', 'security_question'))
  NOT VALID;
