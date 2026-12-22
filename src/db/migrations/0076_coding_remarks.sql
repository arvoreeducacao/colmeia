CREATE TABLE recruiting_coding_remarks (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES recruiting_coding_sessions (id),
  kind text NOT NULL CHECK (kind IN ('message', 'note')),
  author_id uuid NOT NULL REFERENCES people (id),
  at_seconds integer NOT NULL CHECK (at_seconds >= 0),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_coding_remarks_session_idx ON recruiting_coding_remarks (session_id, at_seconds);
