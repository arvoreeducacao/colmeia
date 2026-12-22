CREATE TABLE recruiting_coding_agents (
  session_id uuid NOT NULL REFERENCES recruiting_coding_sessions (id),
  key text NOT NULL CHECK (key ~ '^agent-[0-9]{1,3}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  recording text,
  created_at timestamptz NOT NULL DEFAULT now(),
  merged_at timestamptz,
  closed_at timestamptz,
  PRIMARY KEY (session_id, key)
);

ALTER TABLE recruiting_coding_ai_calls ADD COLUMN agent_key text NOT NULL DEFAULT 'main';

ALTER TABLE recruiting_coding_events DROP CONSTRAINT recruiting_coding_events_kind_check;
ALTER TABLE recruiting_coding_events ADD CONSTRAINT recruiting_coding_events_kind_check
  CHECK (kind IN (
    'extend', 'cut_ai', 'end', 'paste', 'test_run', 'file_open', 'browse',
    'agent_open', 'agent_rename', 'agent_merge', 'agent_close'
  ));
