CREATE TABLE recruiting_coding_activity (
  id uuid PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES people (id),
  action text NOT NULL CHECK (action IN (
    'challenge_added', 'challenge_imported', 'challenge_changed', 'challenge_published',
    'challenge_unpublished', 'challenge_archived', 'kit_saved'
  )),
  target text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_coding_activity_created_idx ON recruiting_coding_activity (created_at DESC);
