CREATE TABLE recruiting_linkedin_accounts (
  person_id uuid PRIMARY KEY REFERENCES people (id),
  account text UNIQUE,
  status text NOT NULL CHECK (status IN ('connecting', 'active', 'disconnected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  connected_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE recruiting_prospects DROP CONSTRAINT IF EXISTS recruiting_prospects_found_via_check;
ALTER TABLE recruiting_prospects ADD CONSTRAINT recruiting_prospects_found_via_check
  CHECK (found_via IN ('web_search', 'linkedin_search', 'past_candidate', 'manual'));

ALTER TABLE recruiting_prospects ADD COLUMN channel text CHECK (channel IN ('email', 'linkedin', 'by_hand'));
ALTER TABLE recruiting_prospects ADD COLUMN sender_id uuid REFERENCES people (id);
ALTER TABLE recruiting_prospects ADD COLUMN messaged_at timestamptz;
