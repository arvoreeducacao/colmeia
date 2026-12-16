ALTER TABLE recruiting_coding_challenges DROP CONSTRAINT recruiting_coding_challenges_status_check;
ALTER TABLE recruiting_coding_challenges ADD CONSTRAINT recruiting_coding_challenges_status_check
  CHECK (status IN ('draft', 'checking', 'error', 'active', 'archived'));
ALTER TABLE recruiting_coding_challenges DROP CONSTRAINT recruiting_coding_challenges_duration_minutes_check;
ALTER TABLE recruiting_coding_challenges ADD CONSTRAINT recruiting_coding_challenges_duration_minutes_check
  CHECK (duration_minutes >= 5 AND duration_minutes <= 600);
ALTER TABLE recruiting_coding_challenges ADD COLUMN reference_files jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE recruiting_coding_challenges ADD COLUMN check_report jsonb;
ALTER TABLE recruiting_coding_challenges ADD COLUMN check_task_arn text;
ALTER TABLE recruiting_coding_challenges ADD COLUMN checked_at timestamptz;

ALTER TABLE recruiting_coding_sessions ADD COLUMN position integer NOT NULL DEFAULT 0 CHECK (position >= 0 AND position < 10);
