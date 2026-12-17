ALTER TABLE review_cycles ADD COLUMN self_review boolean NOT NULL DEFAULT false;

ALTER TABLE performance_reviews
  ADD COLUMN self_status text CHECK (self_status IN ('drafting', 'to_sign', 'signed')),
  ADD COLUMN self_draft text,
  ADD COLUMN self_content text,
  ADD COLUMN self_draft_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN self_drafted_at timestamptz,
  ADD COLUMN self_notified_at timestamptz,
  ADD COLUMN self_chased_at timestamptz,
  ADD COLUMN self_signed_at timestamptz;

CREATE INDEX performance_reviews_self_drafting_idx ON performance_reviews (self_status) WHERE self_status = 'drafting';
