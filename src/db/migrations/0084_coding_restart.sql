CREATE TABLE recruiting_coding_snapshots (
  session_id uuid PRIMARY KEY REFERENCES recruiting_coding_sessions (id),
  snapshot text NOT NULL,
  taken_at timestamptz NOT NULL
);

ALTER TABLE recruiting_coding_sessions ADD COLUMN restarted_at timestamptz;

ALTER TABLE recruiting_coding_events DROP CONSTRAINT recruiting_coding_events_kind_check;
ALTER TABLE recruiting_coding_events ADD CONSTRAINT recruiting_coding_events_kind_check
  CHECK (kind IN (
    'extend', 'cut_ai', 'end', 'paste', 'test_run', 'file_open', 'browse',
    'agent_open', 'agent_rename', 'agent_merge', 'agent_close', 'restart'
  ));
