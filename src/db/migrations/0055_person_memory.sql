CREATE TABLE memory_notes (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  kind text NOT NULL CHECK (kind IN ('profile', 'moment', 'preference', 'history')),
  content text NOT NULL,
  source text NOT NULL CHECK (source IN ('people_team', 'person', 'agent')),
  author_id uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removed_by uuid REFERENCES people (id)
);

CREATE INDEX memory_notes_person_idx ON memory_notes (person_id, created_at) WHERE removed_at IS NULL;
CREATE INDEX memory_notes_removed_idx ON memory_notes (removed_at) WHERE removed_at IS NOT NULL;
