ALTER TABLE recruiting_coding_sessions
  ADD COLUMN browser_key_hash text,
  ADD COLUMN browser_released_at timestamptz;

ALTER TABLE recruiting_coding_events DROP CONSTRAINT recruiting_coding_events_kind_check;
ALTER TABLE recruiting_coding_events ADD CONSTRAINT recruiting_coding_events_kind_check
  CHECK (kind IN (
    'extend', 'cut_ai', 'end', 'paste', 'test_run', 'file_open', 'browse', 'file_save',
    'agent_open', 'agent_rename', 'agent_merge', 'agent_close', 'restart',
    'browser_release', 'browser_change'
  ));
