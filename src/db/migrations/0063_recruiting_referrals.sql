CREATE TABLE recruiting_referrals (
  id uuid PRIMARY KEY,
  opening_id uuid NOT NULL REFERENCES recruiting_openings (id),
  referrer_id uuid NOT NULL REFERENCES people (id),
  candidate_id uuid NOT NULL REFERENCES recruiting_candidates (id),
  linkedin_url text,
  note text,
  token_hash text NOT NULL UNIQUE,
  application_id uuid UNIQUE REFERENCES recruiting_applications (id),
  invited_at timestamptz NOT NULL DEFAULT now(),
  link_sent_at timestamptz,
  told_state text,
  told_at timestamptz,
  UNIQUE (opening_id, candidate_id)
);

CREATE INDEX recruiting_referrals_referrer_idx ON recruiting_referrals (referrer_id, invited_at DESC);
CREATE INDEX recruiting_referrals_linked_idx ON recruiting_referrals (application_id) WHERE application_id IS NOT NULL;
