ALTER TABLE recruiting_openings ADD COLUMN listed boolean NOT NULL DEFAULT true;

CREATE TABLE recruiting_prospects (
  id uuid PRIMARY KEY,
  opening_id uuid NOT NULL REFERENCES recruiting_openings (id),
  name text NOT NULL,
  city text,
  headline text,
  profile_url text,
  found_via text NOT NULL CHECK (found_via IN ('web_search', 'past_candidate', 'manual')),
  found_where text NOT NULL,
  why text NOT NULL,
  email text,
  email_index text,
  status text NOT NULL CHECK (status IN (
    'found', 'approved', 'contacted', 'interested', 'applied', 'declined', 'opted_out', 'discarded', 'no_reply'
  )),
  outreach text,
  thread text,
  reply text,
  last_inbound_id text,
  added_by uuid REFERENCES people (id),
  approved_by uuid REFERENCES people (id),
  application_id uuid REFERENCES recruiting_applications (id),
  contacted_at timestamptz,
  reminded_at timestamptz,
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_prospects_opening_idx ON recruiting_prospects (opening_id, status);
CREATE UNIQUE INDEX recruiting_prospects_email_idx ON recruiting_prospects (opening_id, email_index);

CREATE TABLE recruiting_contact_blocks (
  email_index text PRIMARY KEY,
  blocked_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE read_audit DROP CONSTRAINT IF EXISTS read_audit_subject_kind_check;
ALTER TABLE read_audit ADD CONSTRAINT read_audit_subject_kind_check
  CHECK (subject_kind IN ('person', 'candidate', 'survey', 'report', 'prospect'));
