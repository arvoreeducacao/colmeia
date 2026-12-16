ALTER TABLE recruiting_coding_sessions ADD COLUMN ai_cut_at timestamptz;
ALTER TABLE recruiting_coding_sessions ADD COLUMN extra_minutes integer NOT NULL DEFAULT 0
  CHECK (extra_minutes >= 0 AND extra_minutes <= 240);

CREATE TABLE recruiting_coding_events (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES recruiting_coding_sessions (id),
  kind text NOT NULL CHECK (kind IN ('extend', 'cut_ai', 'end', 'paste')),
  actor_id uuid REFERENCES people (id),
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_coding_events_session_idx ON recruiting_coding_events (session_id, created_at);
