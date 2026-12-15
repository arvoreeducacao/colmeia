ALTER TABLE recruiting_trials ADD COLUMN token_hash text UNIQUE;
ALTER TABLE recruiting_trials ADD COLUMN consent_at timestamptz;
ALTER TABLE recruiting_trials ADD COLUMN plan jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE recruiting_call_scenarios (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('cold_call', 'objection', 'callback')),
  difficulty text NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  persona_name text NOT NULL,
  persona_role text NOT NULL,
  school_name text NOT NULL,
  persona jsonb NOT NULL,
  briefing jsonb NOT NULL,
  objective text NOT NULL,
  scorecard jsonb NOT NULL,
  eval_prompt text,
  voice_id text,
  estimated_minutes integer NOT NULL DEFAULT 5 CHECK (estimated_minutes > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recruiting_trial_calls (
  id uuid PRIMARY KEY,
  trial_id uuid NOT NULL REFERENCES recruiting_trials (id),
  step integer NOT NULL CHECK (step > 0),
  scenario_id uuid NOT NULL REFERENCES recruiting_call_scenarios (id),
  status text NOT NULL CHECK (status IN ('running', 'grading', 'done', 'failed')),
  conversation_id text UNIQUE,
  transcript text,
  coaching jsonb,
  score numeric(3, 1) CHECK (score >= 0 AND score <= 10),
  duration_seconds integer CHECK (duration_seconds >= 0),
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX recruiting_trial_calls_trial_idx ON recruiting_trial_calls (trial_id, step, started_at);
CREATE INDEX recruiting_trial_calls_grading_idx ON recruiting_trial_calls (finished_at) WHERE status = 'grading';

CREATE TABLE recruiting_call_exercises (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  objective text NOT NULL,
  instructions text NOT NULL,
  section_title text,
  base_content text NOT NULL,
  cases jsonb NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recruiting_trial_exercise_tests (
  id uuid PRIMARY KEY,
  trial_id uuid NOT NULL REFERENCES recruiting_trials (id),
  exercise_id uuid NOT NULL REFERENCES recruiting_call_exercises (id),
  test_no integer NOT NULL CHECK (test_no > 0),
  content text NOT NULL,
  lines_added integer NOT NULL DEFAULT 0,
  lines_removed integer NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
  result jsonb,
  score numeric(3, 1) CHECK (score >= 0 AND score <= 10),
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trial_id, test_no)
);

CREATE INDEX recruiting_trial_exercise_tests_queue_idx ON recruiting_trial_exercise_tests (created_at)
  WHERE status IN ('queued', 'running');

CREATE TABLE recruiting_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
