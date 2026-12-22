CREATE TABLE probation_question_parts (
  respondent text PRIMARY KEY CHECK (respondent IN ('person', 'leader')),
  questions text[] NOT NULL,
  approved_at timestamptz,
  last_approved_at timestamptz,
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO probation_question_parts (respondent, questions, approved_at, last_approved_at, updated_by, updated_at)
SELECT 'person', person, approved_at, approved_at, updated_by, updated_at FROM probation_question_drafts;

INSERT INTO probation_question_parts (respondent, questions, updated_by, updated_at)
SELECT 'leader', leader, updated_by, updated_at FROM probation_question_drafts WHERE cardinality(leader) > 0;
