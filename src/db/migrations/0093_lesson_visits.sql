CREATE TABLE learning_visits (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  track_id text NOT NULL,
  lesson_id text NOT NULL,
  opened_at timestamptz NOT NULL,
  seen_at timestamptz NOT NULL,
  seconds integer NOT NULL DEFAULT 0 CHECK (seconds >= 0)
);

CREATE INDEX learning_visits_person_idx ON learning_visits (person_id);
CREATE INDEX learning_visits_track_idx ON learning_visits (track_id, person_id);
