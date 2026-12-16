CREATE TABLE recruiting_coding_recordings (
  session_id uuid PRIMARY KEY REFERENCES recruiting_coding_sessions (id),
  recording text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
