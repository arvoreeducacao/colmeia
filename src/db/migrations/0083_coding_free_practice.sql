ALTER TABLE recruiting_coding_sessions ALTER COLUMN challenge_id DROP NOT NULL;
ALTER TABLE recruiting_coding_sessions ADD CONSTRAINT recruiting_coding_sessions_challenge_check
  CHECK (practice OR challenge_id IS NOT NULL);
CREATE INDEX recruiting_coding_ai_calls_created_idx ON recruiting_coding_ai_calls (created_at);
