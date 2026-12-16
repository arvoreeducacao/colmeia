CREATE TABLE review_cycles (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  sign_by date NOT NULL,
  calibration_on date NOT NULL,
  conversations_by date NOT NULL,
  min_tenure_days integer NOT NULL DEFAULT 90 CHECK (min_tenure_days BETWEEN 0 AND 365),
  model jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
  created_by uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  closed_at timestamptz,
  CHECK (period_start < period_end)
);

CREATE TABLE performance_reviews (
  id uuid PRIMARY KEY,
  cycle_id uuid NOT NULL REFERENCES review_cycles (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id),
  reviewer_id uuid REFERENCES people (id),
  status text NOT NULL CHECK (status IN ('excluded', 'drafting', 'to_sign', 'signed', 'closed')),
  excluded_reason text CHECK (excluded_reason IN ('too_new', 'probation', 'no_leader')),
  draft text,
  content text,
  placement text,
  draft_attempts integer NOT NULL DEFAULT 0,
  drafted_at timestamptz,
  notified_at timestamptz,
  signed_by uuid REFERENCES people (id),
  signed_at timestamptz,
  calibrated_by uuid REFERENCES people (id),
  calibrated_at timestamptz,
  closed_by uuid REFERENCES people (id),
  closed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, person_id)
);

CREATE INDEX performance_reviews_reviewer_idx ON performance_reviews (reviewer_id);
CREATE INDEX performance_reviews_person_idx ON performance_reviews (person_id);
CREATE INDEX performance_reviews_drafting_idx ON performance_reviews (status) WHERE status = 'drafting';
