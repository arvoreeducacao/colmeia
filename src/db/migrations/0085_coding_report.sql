CREATE TABLE recruiting_coding_prep_progress (
  trial_id uuid PRIMARY KEY REFERENCES recruiting_trials (id),
  sections_read text[] NOT NULL DEFAULT '{}',
  opened_at timestamptz NOT NULL,
  seen_at timestamptz NOT NULL
);

ALTER TABLE recruiting_coding_agents ADD COLUMN changes jsonb;

ALTER TABLE recruiting_coding_events DROP CONSTRAINT recruiting_coding_events_kind_check;
ALTER TABLE recruiting_coding_events ADD CONSTRAINT recruiting_coding_events_kind_check
  CHECK (kind IN (
    'extend', 'cut_ai', 'end', 'paste', 'test_run', 'file_open', 'browse', 'file_save',
    'agent_open', 'agent_rename', 'agent_merge', 'agent_close', 'restart'
  ));
