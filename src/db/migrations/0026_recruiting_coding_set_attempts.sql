DROP INDEX recruiting_coding_sessions_open_idx;
CREATE UNIQUE INDEX recruiting_coding_sessions_open_idx ON recruiting_coding_sessions (trial_id)
  WHERE status IN ('starting', 'running');
CREATE UNIQUE INDEX recruiting_coding_sessions_position_open_idx ON recruiting_coding_sessions (trial_id, position)
  WHERE status IN ('starting', 'running', 'grading');
