ALTER TABLE probation_question_drafts ADD COLUMN last_approved_at timestamptz;

UPDATE probation_question_drafts SET last_approved_at = approved_at;
