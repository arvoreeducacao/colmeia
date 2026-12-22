ALTER TABLE recruiting_coding_challenges ADD COLUMN visible_command text;

ALTER TABLE recruiting_coding_events DROP CONSTRAINT recruiting_coding_events_kind_check;
ALTER TABLE recruiting_coding_events ADD CONSTRAINT recruiting_coding_events_kind_check
  CHECK (kind IN ('extend', 'cut_ai', 'end', 'paste', 'test_run', 'file_open', 'browse'));
