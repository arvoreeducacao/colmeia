ALTER TABLE recruiting_applications ADD COLUMN contact_consent_at timestamptz;

CREATE TABLE recruiting_internal_checks (
  opening_id uuid PRIMARY KEY REFERENCES recruiting_openings (id),
  matched_at timestamptz,
  pooled_at timestamptz
);

CREATE TABLE recruiting_internal_matches (
  id uuid PRIMARY KEY,
  opening_id uuid NOT NULL REFERENCES recruiting_openings (id),
  person_id uuid NOT NULL REFERENCES people (id),
  leader_id uuid REFERENCES people (id),
  status text NOT NULL CHECK (status IN ('proposed', 'invited', 'dismissed')),
  reasons text NOT NULL,
  message text NOT NULL,
  leader_note text,
  message_edited boolean NOT NULL DEFAULT false,
  note_edited boolean NOT NULL DEFAULT false,
  sent_via text CHECK (sent_via IN ('slack', 'by_hand')),
  leader_told boolean NOT NULL DEFAULT false,
  decided_by uuid REFERENCES people (id),
  decided_at timestamptz,
  proposed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (opening_id, person_id)
);

CREATE INDEX recruiting_internal_matches_opening_idx ON recruiting_internal_matches (opening_id, status);
